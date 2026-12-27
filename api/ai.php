<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

/*
 * AI services for Echo Reader.
 *
 * Actions:
 *   tts    POST {text, voice?, rate?}  -> JSON {audio: base64 mp3, cached: bool}
 *   chat   POST {message, history?}    -> JSON {answer: string}
 *   status GET                          -> limits left for the signed-in user
 *   ping   GET                          -> whether each service has a key (admin only)
 *
 * Every paid call writes one row to ai_usage. Keys live in
 * public_html/.private/config.php under 'ai'. They never reach the browser.
 */

$aiConfig = isset($config['ai']) && is_array($config['ai']) ? $config['ai'] : [];
$privateDir = dirname(__DIR__) . '/.private';
$cacheDir = $privateDir . '/ai-cache';
$action = strtolower(trim((string)($_GET['action'] ?? '')));
$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

function ai_setting(string $key, string $default): string
{
    global $pdo;
    static $loaded = null;
    if ($loaded === null) {
        $loaded = [];
        try {
            foreach ($pdo->query('SELECT setting_key, setting_value FROM ai_settings')->fetchAll() as $row) {
                $loaded[(string)$row['setting_key']] = (string)$row['setting_value'];
            }
        } catch (Throwable $ignored) {
            $loaded = [];
        }
    }
    return array_key_exists($key, $loaded) ? $loaded[$key] : $default;
}

function ai_flag(string $key, bool $default): bool
{
    return ai_setting($key, $default ? '1' : '0') === '1';
}

function ai_number(string $key, float $default): float
{
    $value = ai_setting($key, (string)$default);
    return is_numeric($value) ? (float)$value : $default;
}

function ai_month_spend(): float
{
    global $pdo;
    $query = $pdo->query("SELECT COALESCE(SUM(cost_usd),0) FROM ai_usage WHERE created_at >= DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-01')");
    return (float)$query->fetchColumn();
}

function ai_user_day_chars(int $userId): int
{
    global $pdo;
    $query = $pdo->prepare("SELECT COALESCE(SUM(characters),0) FROM ai_usage WHERE user_id=? AND service='tts' AND status IN ('ok','error') AND created_at >= UTC_TIMESTAMP() - INTERVAL 1 DAY");
    $query->execute([$userId]);
    return (int)$query->fetchColumn();
}

function ai_user_day_tokens(int $userId): int
{
    global $pdo;
    $query = $pdo->prepare("SELECT COALESCE(SUM(input_tokens+output_tokens),0) FROM ai_usage WHERE user_id=? AND service='chat' AND status IN ('ok','error') AND created_at >= UTC_TIMESTAMP() - INTERVAL 1 DAY");
    $query->execute([$userId]);
    return (int)$query->fetchColumn();
}

function ai_record(int $userId, string $service, string $provider, string $model, string $voice, int $characters, int $inputTokens, int $outputTokens, float $cost, string $status, string $errorCode, int $durationMs): void
{
    global $pdo;
    try {
        $insert = $pdo->prepare('INSERT INTO ai_usage (user_id,service,provider,model,voice,characters,input_tokens,output_tokens,cost_usd,status,error_code,duration_ms) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
        $insert->execute([$userId, $service, $provider, $model, $voice, $characters, $inputTokens, $outputTokens, round($cost, 6), $status, substr($errorCode, 0, 40), max(0, $durationMs)]);
    } catch (Throwable $ignored) {
    }
}

/** POST JSON to a URL. Returns [status, decoded body or null, raw body, error]. */
function ai_http(string $url, array $headers, string $payload, int $timeout = 45): array
{
    if (function_exists('curl_init')) {
        $handle = curl_init($url);
        curl_setopt_array($handle, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $payload,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 2,
        ]);
        $raw = curl_exec($handle);
        $status = (int)curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
        $failure = $raw === false ? ('cURL: ' . curl_error($handle)) : '';
        curl_close($handle);
        if ($raw === false) {
            return [0, null, '', substr($failure, 0, 200)];
        }
        return [$status, json_decode((string)$raw, true) ?: null, (string)$raw, ''];
    }
    $context = stream_context_create(['http' => [
        'method' => 'POST',
        'header' => implode("\r\n", $headers),
        'content' => $payload,
        'timeout' => $timeout,
        'ignore_errors' => true,
        'follow_location' => 1,
        'max_redirects' => 2,
    ]]);
    $raw = @file_get_contents($url, false, $context);
    if ($raw === false) {
        $last = error_get_last();
        return [0, null, '', substr((string)($last['message'] ?? 'HTTPS request failed'), 0, 200)];
    }
    $status = 0;
    foreach ($http_response_header ?? [] as $line) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', (string)$line, $match)) {
            $status = (int)$match[1];
        }
    }
    return [$status, json_decode((string)$raw, true) ?: null, (string)$raw, ''];
}

function ai_b64url(string $value): string
{
    return rtrim(strtr(base64_encode($value), '+/', '-_'), '=');
}

/** Service-account token for Google Cloud. Cached in .private until it is nearly expired. */
function ai_google_token(array $aiConfig, string $cacheDir): string
{
    global $privateDir;
    $tokenFile = $cacheDir . '/google-token.json';
    if (is_file($tokenFile)) {
        $saved = json_decode((string)@file_get_contents($tokenFile), true);
        if (is_array($saved) && !empty($saved['token']) && (int)($saved['expires_at'] ?? 0) > time() + 120) {
            return (string)$saved['token'];
        }
    }

    $keyJson = '';
    $keyPath = (string)($aiConfig['google_key_file'] ?? '');
    if ($keyPath !== '' && !preg_match('#^([a-z]+:|/|\\\\|[A-Za-z]:[/\\\\])#i', $keyPath)) {
        $keyPath = $privateDir . '/' . ltrim($keyPath, '/');
    }
    if ($keyPath === '') {
        $keyPath = $privateDir . '/google-tts.json';
    }
    if (is_file($keyPath)) {
        $keyJson = (string)@file_get_contents($keyPath);
    } elseif (!empty($aiConfig['google_key_json'])) {
        $keyJson = (string)$aiConfig['google_key_json'];
    }
    $key = $keyJson !== '' ? json_decode($keyJson, true) : null;
    if (!is_array($key) || empty($key['client_email']) || empty($key['private_key'])) {
        throw new RuntimeException('Google service account key is missing.');
    }
    if (!function_exists('openssl_sign')) {
        throw new RuntimeException('PHP OpenSSL is not available.');
    }
    $tokenUri = (string)($key['token_uri'] ?? 'https://oauth2.googleapis.com/token');
    $now = time();
    $header = ai_b64url((string)json_encode(['alg' => 'RS256', 'typ' => 'JWT', 'kid' => (string)($key['private_key_id'] ?? '')]));
    $claim = ai_b64url((string)json_encode([
        'iss' => (string)$key['client_email'],
        'scope' => 'https://www.googleapis.com/auth/cloud-platform',
        'aud' => $tokenUri,
        'iat' => $now,
        'exp' => $now + 3500,
    ]));
    $signature = '';
    if (!openssl_sign($header . '.' . $claim, $signature, (string)$key['private_key'], OPENSSL_ALGO_SHA256)) {
        throw new RuntimeException('Google token signing failed.');
    }
    $assertion = $header . '.' . $claim . '.' . ai_b64url($signature);
    [$status, $body, $raw, $failure] = ai_http(
        $tokenUri,
        ['Content-Type: application/x-www-form-urlencoded'],
        http_build_query([
            'grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            'assertion' => $assertion,
        ]),
        20
    );
    if ($status !== 200 || !is_array($body) || empty($body['access_token'])) {
        error_log('Echo Reader AI: Google token failed HTTP ' . $status . ' ' . substr((string)($failure ?: $raw), 0, 300));
        throw new RuntimeException('Google sign-in failed.');
    }
    $token = (string)$body['access_token'];
    $expiresAt = $now + max(60, (int)($body['expires_in'] ?? 3600)) - 120;
    if (!is_dir($cacheDir)) {
        @mkdir($cacheDir, 0700, true);
    }
    @file_put_contents($tokenFile, json_encode(['token' => $token, 'expires_at' => $expiresAt]), LOCK_EX);
    @chmod($tokenFile, 0600);
    return $token;
}

function ai_cache_path(string $cacheDir, string $hash): string
{
    return $cacheDir . '/' . $hash . '.mp3';
}

// ---------------------------------------------------------------------------
// status: what this user may still use. No budget totals, no other users.
// ---------------------------------------------------------------------------
function ai_can_narrate(int $userId): bool
{
    global $pdo;
    $permissions = user_permissions($userId);
    if (in_array('platform.premium', $permissions, true) || in_array('platform.pro_plus', $permissions, true)) {
        return true;
    }
    // Version 2: paid membership plans include Google narration.
    if (function_exists('subs_user_has_plan') && subs_user_has_plan($pdo, $userId, 'plus')) {
        return true;
    }
    // Match the legacy Echo Plus membership flag used by auth.php.
    $query = $pdo->prepare('SELECT echo_plus FROM users WHERE id = ?');
    $query->execute([$userId]);
    return (bool)$query->fetchColumn();
}

if ($action === 'status') {
    $userId = require_user_id();
    $effective = subs_user_effective($pdo, $userId);
    $proPlus = subs_user_has_plan($pdo, $userId, 'pro_plus');
    $chatEnabled = $proPlus && ai_flag('chat_enabled', true);
    $canNarrate = ai_can_narrate($userId);
    $ttsUsage = subs_usage_snapshot($pdo, $userId, 'tts');
    $aiUsage = subs_usage_snapshot($pdo, $userId, 'ai');
    $dailyChars = (int)ai_number('tts_daily_chars', 8000);
    $dailyTokens = (int)ai_number('chat_daily_tokens', 40000);
    $ttsLeft = $ttsUsage['remaining'];
    if ($dailyChars > 0) $ttsLeft = min($ttsLeft, max(0, $dailyChars - ai_user_day_chars($userId)));
    $chatLeft = $chatEnabled ? $aiUsage['remaining'] : 0;
    if ($chatEnabled && $dailyTokens > 0) $chatLeft = min($chatLeft, max(0, $dailyTokens - ai_user_day_tokens($userId)));
    reply([
        'tts_enabled' => $canNarrate && ai_flag('tts_enabled', true),
        'chat_enabled' => $chatEnabled,
        'echo_pro_plus' => $proPlus,
        'voice' => ai_setting('tts_voice', 'en-US-Chirp3-HD-Charon'),
        'plan_key' => $effective['plan_key'],
        'plan_name' => $effective['plan'] ? $effective['plan']['display_name'] : 'EchoReader Free',
        'renewal_date' => $effective['period_end'],
        'resets_at' => $ttsUsage['resets_at'],
        'tts_chars_left' => $ttsLeft,
        'chat_tokens_left' => $chatLeft,
        'tts_monthly' => ['used' => $ttsUsage['used'], 'limit' => $ttsUsage['limit'], 'remaining' => $ttsUsage['remaining']],
        'ai_monthly' => ['used' => $aiUsage['used'], 'limit' => $aiUsage['limit'], 'remaining' => $aiUsage['remaining']],
    ]);
}

// ---------------------------------------------------------------------------
// tts: text in, base64 MP3 out. Cached by text and voice, so repeats are free.
// ---------------------------------------------------------------------------
if ($action === 'tts') {
    $userId = require_user_id();
    if (!ai_can_narrate($userId)) {
        reply(['error' => 'Google narration requires Echo Plus or Pro Plus.', 'code' => 'premium_required'], 403);
    }
    if ($method !== 'POST') {
        reply(['error' => 'Use POST for this action.'], 405);
    }
    require_same_origin();
    $body = request_body();
    $text = trim((string)($body['text'] ?? ''));
    if ($text === '') {
        reply(['error' => 'No text to read.'], 422);
    }
    // Google allows 5,000 bytes per request. Never trim text; the reader sends short chunks.
    if (strlen($text) > 4200) {
        reply(['error' => 'This passage is too long to read in one piece.', 'code' => 'too_long'], 413);
    }
    $voice = preg_replace('/[^A-Za-z0-9_-]/', '', (string)($body['voice'] ?? ''));
    if ($voice === '') {
        $voice = preg_replace('/[^A-Za-z0-9_-]/', '', ai_setting('tts_voice', 'en-US-Chirp3-HD-Charon'));
    }
    $rate = (float)($body['rate'] ?? 1);
    $rate = max(0.5, min(2.0, $rate));
    $characters = mb_strlen($text);
    $hash = hash('sha256', $voice . '|' . number_format($rate, 2, '.', '') . '|' . $text);
    $started = microtime(true);

    if (!is_dir($cacheDir)) {
        @mkdir($cacheDir, 0700, true);
    }
    $audioPath = ai_cache_path($cacheDir, $hash);
    if (is_file($audioPath) && filesize($audioPath) > 500) {
        $audio = (string)@file_get_contents($audioPath);
        if ($audio !== '') {
            try {
                $pdo->prepare('UPDATE ai_audio_cache SET hits=hits+1 WHERE audio_hash=?')->execute([$hash]);
            } catch (Throwable $ignored) {
            }
            reply(['audio' => base64_encode($audio), 'cached' => true, 'characters' => $characters]);
        }
    }

    if (!ai_flag('tts_enabled', true)) {
        reply(['error' => 'The reading voice is switched off.', 'code' => 'disabled'], 409);
    }
    $characterLimit = (int)ai_number('tts_daily_chars', 8000);
    if ($characterLimit > 0 && ai_user_day_chars($userId) + $characters > $characterLimit) {
        ai_record($userId, 'tts', 'google', 'chirp3-hd', $voice, 0, 0, 0, 0.0, 'blocked', 'daily_limit', (int)((microtime(true) - $started) * 1000));
        reply(['error' => 'The reading voice limit for today is used up.', 'code' => 'limit'], 429);
    }
    // Monthly plan allowance and app spending ceiling are reserved before the paid call.
    $ratePerMillion = ai_number('tts_rate_per_million', 30.0);
    $estimatedCost = $characters / 1000000 * $ratePerMillion;
    $reserve = subs_usage_reserve($pdo, $userId, 'tts', $characters, $estimatedCost, $hash);
    if (empty($reserve['ok'])) {
        $reason = (string)($reserve['reason'] ?? 'error');
        ai_record($userId, 'tts', 'google', 'chirp3-hd', $voice, 0, 0, 0, 0.0, 'blocked', $reason === 'error' ? 'reserve_error' : $reason, (int)((microtime(true) - $started) * 1000));
        if ($reason === 'budget') {
            reply(['error' => 'The reading voice is paused for this month.', 'code' => 'budget'], 402);
        }
        if ($reason === 'allowance') {
            reply(['error' => 'Your cloud narration allowance for this month is used up. Using your device voice instead.', 'code' => 'allowance'], 429);
        }
        reply(['error' => 'The reading voice is unavailable right now.', 'code' => 'provider'], 502);
    }
    $reservationId = (int)$reserve['reservation_id'];

    try {
        $token = ai_google_token($aiConfig, $cacheDir);
    } catch (Throwable $error) {
        subs_usage_release($pdo, $reservationId);
        ai_record($userId, 'tts', 'google', 'chirp3-hd', $voice, 0, 0, 0, 0.0, 'error', 'key_missing', (int)((microtime(true) - $started) * 1000));
        reply(['error' => 'The reading voice is not set up yet.', 'code' => 'setup'], 503);
    }

    $payload = json_encode([
        'input' => ['text' => $text],
        'voice' => ['languageCode' => 'en-US', 'name' => $voice],
        'audioConfig' => ['audioEncoding' => 'MP3', 'speakingRate' => $rate],
    ]);
    [$status, $decoded, $raw, $failure] = ai_http(
        'https://texttospeech.googleapis.com/v1/text:synthesize',
        ['Authorization: Bearer ' . $token, 'Content-Type: application/json'],
        (string)$payload
    );
    $durationMs = (int)((microtime(true) - $started) * 1000);
    $audio = is_array($decoded) && !empty($decoded['audioContent']) ? base64_decode((string)$decoded['audioContent'], true) : false;
    if ($status !== 200 || $audio === false || $audio === '') {
        $errorCode = 'tts_' . $status;
        error_log('Echo Reader AI: TTS failed HTTP ' . $status . ' ' . substr((string)($failure ?: $raw), 0, 300));
        subs_usage_release($pdo, $reservationId);
        ai_record($userId, 'tts', 'google', 'chirp3-hd', $voice, 0, 0, 0, 0.0, 'error', $errorCode, $durationMs);
        reply(['error' => 'The reading voice is unavailable right now.', 'code' => 'provider'], 502);
    }

    $cost = $estimatedCost;
    @file_put_contents($audioPath, $audio, LOCK_EX);
    @chmod($audioPath, 0600);
    try {
        $insert = $pdo->prepare('INSERT INTO ai_audio_cache (audio_hash,voice,characters,bytes,created_at) VALUES (?,?,?,?,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE hits=hits+1');
        $insert->execute([$hash, $voice, $characters, strlen($audio)]);
    } catch (Throwable $ignored) {
    }
    subs_usage_commit($pdo, $reservationId, $characters, $cost);
    ai_record($userId, 'tts', 'google', 'chirp3-hd', $voice, $characters, 0, 0, $cost, 'ok', '', $durationMs);
    reply(['audio' => base64_encode($audio), 'cached' => false, 'characters' => $characters]);
}

// ---------------------------------------------------------------------------
// chat: "Ask Echo" through OpenRouter. Token counts come from the provider.
// ---------------------------------------------------------------------------
if ($action === 'chat') {
    $userId = require_user_id();
    if (!subs_user_has_plan($pdo, $userId, 'pro_plus')) {
        reply(['error' => 'Ask Echo is included with EchoReader Pro Plus.', 'code' => 'pro_plus_required'], 403);
    }
    if ($method !== 'POST') {
        reply(['error' => 'Use POST for this action.'], 405);
    }
    require_same_origin();
    $body = request_body();
    $message = trim((string)($body['message'] ?? ''));
    if ($message === '') {
        reply(['error' => 'Type a question first.'], 422);
    }
    $message = mb_substr($message, 0, 1500);
    if (!ai_flag('chat_enabled', true)) {
        reply(['error' => 'The assistant is switched off.', 'code' => 'disabled'], 409);
    }
    $tokenLimit = (int)ai_number('chat_daily_tokens', 40000);
    if ($tokenLimit > 0 && ai_user_day_tokens($userId) >= $tokenLimit) {
        reply(['error' => 'You reached the assistant limit for today.', 'code' => 'limit'], 429);
    }
    $apiKey = trim((string)($aiConfig['openrouter_key'] ?? ''));
    if ($apiKey === '') {
        reply(['error' => 'The assistant is not set up yet.', 'code' => 'setup'], 503);
    }
    $historyInput = is_array($body['history'] ?? null) ? $body['history'] : [];
    $estimateTokens = max(700, (int)ceil((mb_strlen($message) + count(array_slice($historyInput, -6)) * 160) / 4) + 400);
    $estimateCost = ($estimateTokens * ai_number('chat_input_rate_per_million', 0.30) + 400 * ai_number('chat_output_rate_per_million', 2.50)) / 1000000;
    $reserve = subs_usage_reserve($pdo, $userId, 'ai', $estimateTokens, $estimateCost, 'chat');
    if (empty($reserve['ok'])) {
        $reason = (string)($reserve['reason'] ?? 'error');
        if ($reason === 'budget') reply(['error' => 'The assistant is paused for this month.', 'code' => 'budget'], 402);
        if ($reason === 'allowance') reply(['error' => 'Your Ask Echo allowance for this month is used up.', 'code' => 'allowance'], 429);
        reply(['error' => 'The assistant is unavailable right now.', 'code' => 'provider'], 502);
    }
    $reservationId = (int)$reserve['reservation_id'];

    $bookTitle = mb_substr(trim((string)($body['book'] ?? '')), 0, 120);
    $system = 'You are Echo, a calm reading companion inside the Echo Reader app. '
        . 'Answer in at most 120 words, in plain English. Be warm and useful. '
        . 'Help with reading habits, book questions, word meanings and chapter recaps. '
        . 'Never mention models, tokens, costs, APIs or that you are a language model. '
        . 'If asked about account, billing or private data, tell the reader to contact support.';
    if ($bookTitle !== '') {
        $system .= ' The reader is currently with the book "' . $bookTitle . '".';
    }
    $messages = [['role' => 'system', 'content' => $system]];
    $history = $body['history'] ?? [];
    if (is_array($history)) {
        foreach (array_slice($history, -6) as $turn) {
            if (!is_array($turn)) {
                continue;
            }
            $role = (string)($turn['role'] ?? '');
            $content = trim((string)($turn['content'] ?? ''));
            if (!in_array($role, ['user', 'assistant'], true) || $content === '') {
                continue;
            }
            $messages[] = ['role' => $role, 'content' => mb_substr($content, 0, 1200)];
        }
    }
    $messages[] = ['role' => 'user', 'content' => $message];

    $model = ai_setting('chat_model', 'google/gemini-3.5-flash-lite');
    $started = microtime(true);
    [$status, $decoded, $raw, $failure] = ai_http(
        'https://openrouter.ai/api/v1/chat/completions',
        [
            'Authorization: Bearer ' . $apiKey,
            'Content-Type: application/json',
            'HTTP-Referer: ' . account_base_url($config),
            'X-Title: Echo Reader',
        ],
        (string)json_encode([
            'model' => $model,
            'messages' => $messages,
            'max_tokens' => 400,
            'temperature' => 0.6,
        ]),
        60
    );
    $durationMs = (int)((microtime(true) - $started) * 1000);
    $answer = is_array($decoded) && isset($decoded['choices'][0]['message']['content'])
        ? trim((string)$decoded['choices'][0]['message']['content'])
        : '';
    $usage = is_array($decoded) && is_array($decoded['usage'] ?? null) ? $decoded['usage'] : [];
    $inputTokens = (int)($usage['prompt_tokens'] ?? 0);
    $outputTokens = (int)($usage['completion_tokens'] ?? 0);
    if ($status !== 200 || $answer === '') {
        error_log('Echo Reader AI: chat failed HTTP ' . $status . ' ' . substr((string)($failure ?: $raw), 0, 300));
        subs_usage_release($pdo, $reservationId);
        ai_record($userId, 'chat', 'openrouter', $model, '', 0, $inputTokens, $outputTokens, 0.0, 'error', 'chat_' . $status, $durationMs);
        reply(['error' => 'The assistant could not answer just now.', 'code' => 'provider'], 502);
    }
    $cost = isset($usage['cost']) && is_numeric($usage['cost'])
        ? (float)$usage['cost']
        : ($inputTokens * ai_number('chat_input_rate_per_million', 0.30) + $outputTokens * ai_number('chat_output_rate_per_million', 2.50)) / 1000000;
    $settledTokens = ($inputTokens + $outputTokens) > 0 ? ($inputTokens + $outputTokens) : $estimateTokens;
    subs_usage_commit($pdo, $reservationId, $settledTokens, $cost);
    ai_record($userId, 'chat', 'openrouter', $model, '', 0, $inputTokens, $outputTokens, $cost, 'ok', '', $durationMs);
    reply(['answer' => $answer]);
}

// ---------------------------------------------------------------------------
// tts_test: admin-only short sample, so the voice can be heard from settings.
// ---------------------------------------------------------------------------
if ($action === 'tts_test') {
    $actorId = require_user_id();
    if (!user_has_permission($actorId, 'ai.manage')) {
        reply(['error' => 'You do not have permission to perform this action.', 'required_permission' => 'ai.manage'], 403);
    }
    if ($method !== 'POST') {
        reply(['error' => 'Use POST for this action.'], 405);
    }
    require_same_origin();
    $body = request_body();
    $voice = preg_replace('/[^A-Za-z0-9_-]/', '', (string)($body['voice'] ?? ''));
    if (!preg_match('/^en-[A-Za-z]{2}-Chirp3-HD-[A-Za-z]+$/', $voice)) {
        $voice = preg_replace('/[^A-Za-z0-9_-]/', '', ai_setting('tts_voice', 'en-US-Chirp3-HD-Charon'));
    }
    $text = 'Echo Reader voice test. This is how your chapters will sound when you press play.';
    $characters = mb_strlen($text);
    $started = microtime(true);
    try {
        $token = ai_google_token($aiConfig, $cacheDir);
    } catch (Throwable $error) {
        reply(['error' => 'The Google key is missing or not valid: ' . $error->getMessage(), 'code' => 'setup'], 503);
    }
    [$status, $decoded, $raw, $failure] = ai_http(
        'https://texttospeech.googleapis.com/v1/text:synthesize',
        ['Authorization: Bearer ' . $token, 'Content-Type: application/json'],
        (string)json_encode([
            'input' => ['text' => $text],
            'voice' => ['languageCode' => 'en-US', 'name' => $voice],
            'audioConfig' => ['audioEncoding' => 'MP3', 'speakingRate' => 1.0],
        ])
    );
    $durationMs = (int)((microtime(true) - $started) * 1000);
    $audio = is_array($decoded) && !empty($decoded['audioContent']) ? base64_decode((string)$decoded['audioContent'], true) : false;
    if ($status !== 200 || $audio === false || $audio === '') {
        error_log('Echo Reader AI: TTS test failed HTTP ' . $status . ' ' . substr((string)($failure ?: $raw), 0, 300));
        ai_record($actorId, 'tts', 'google', 'chirp3-hd', $voice, 0, 0, 0, 0.0, 'error', 'test_' . $status, $durationMs);
        reply(['error' => 'Google answered with HTTP ' . $status . '. Check that billing and the Text-to-Speech API are on.'], 502);
    }
    $cost = $characters / 1000000 * ai_number('tts_rate_per_million', 30.0);
    ai_record($actorId, 'tts', 'google', 'chirp3-hd', $voice, $characters, 0, 0, $cost, 'ok', 'test', $durationMs);
    reply(['audio' => base64_encode($audio), 'voice' => $voice, 'characters' => $characters]);
}

// ---------------------------------------------------------------------------
// ping: admin-only check that both keys are present and working.
// ---------------------------------------------------------------------------
if ($action === 'ping') {
    $actorId = require_user_id();
    if (!user_has_permission($actorId, 'ai.manage')) {
        reply(['error' => 'You do not have permission to perform this action.', 'required_permission' => 'ai.manage'], 403);
    }
    $report = ['google_key' => false, 'openrouter_key' => false, 'google_message' => ''];
    try {
        ai_google_token($aiConfig, $cacheDir);
        $report['google_key'] = true;
    } catch (Throwable $error) {
        $report['google_message'] = $error->getMessage();
    }
    $report['openrouter_key'] = trim((string)($aiConfig['openrouter_key'] ?? '')) !== '';
    reply($report);
}

reply(['error' => 'Unknown AI action.'], 404);
