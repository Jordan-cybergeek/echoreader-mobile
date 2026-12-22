<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';
require_same_origin();
$user = require_permission('platform.sync');
if ($_SERVER['REQUEST_METHOD'] !== 'POST') reply(['error'=>'POST required.'],405);
$key = trim((string)(getenv('UNSPLASH_ACCESS_KEY') ?: ($config['unsplash_access_key'] ?? '')));
if ($key === '' || !function_exists('curl_init')) reply(['error'=>'Unsplash search is not configured on this server yet.'],503);
$body = request_body();
$now = time();
$recent = array_filter($_SESSION['cover_times'] ?? [], static fn($t) => $t > $now - 60);
if (count($recent) >= 10) reply(['error'=>'Please wait a minute before searching again.'],429);
$recent[] = $now;
$_SESSION['cover_times'] = array_values($recent);

function photo_request(string $path, string $key): array {
    $curl = curl_init('https://api.unsplash.com'.$path);
    curl_setopt_array($curl, [
        CURLOPT_RETURNTRANSFER=>true, CURLOPT_CONNECTTIMEOUT=>4, CURLOPT_TIMEOUT=>10,
        CURLOPT_HTTPHEADER=>['Authorization: Client-ID '.$key,'Accept-Version: v1']
    ]);
    $raw = curl_exec($curl);
    $status = curl_getinfo($curl, CURLINFO_HTTP_CODE);
    curl_close($curl);
    $data = is_string($raw) ? json_decode($raw,true) : null;
    if ($status === 429 || $status === 403) reply(['error'=>'Unsplash is temporarily unavailable. Try again later.'],429);
    if ($status !== 200 || !is_array($data)) reply(['error'=>'Could not reach Unsplash. Try again later.'],502);
    return $data;
}

if (isset($body['selection'])) {
    $token = $body['selection'];
    $choice = is_string($token) ? ($_SESSION['cover_choices'][$token] ?? null) : null;
    if (!$choice || $choice['user'] !== $user || $choice['expires'] < $now)
        reply(['error'=>'Please search again to refresh these photos.'],400);
    photo_request($choice['path'], $key);
    unset($_SESSION['cover_choices'][$token]);
    reply(['ok'=>true]);
}
$query = is_string($body['query'] ?? null) ? trim($body['query']) : '';
if ($query === '' || strlen($query)>240) reply(['error'=>'Enter a short search phrase.'],400);
$data = photo_request('/search/photos?'.http_build_query(['query'=>$query,'orientation'=>'portrait','per_page'=>12,'content_filter'=>'high']),$key);
$photos = [];
$_SESSION['cover_choices'] = [];
foreach ($data['results'] ?? [] as $photo) {
    $url = $photo['urls']['small'] ?? '';
    $download = $photo['links']['download_location'] ?? '';
    if (!preg_match('~^https://(images|plus)\.unsplash\.com/~',$url) ||
        !preg_match('~^https://api\.unsplash\.com(/photos/[\w-]+/download(?:\?[^#\s]*)?)$~D',$download,$matches)) continue;
    $token = bin2hex(random_bytes(16));
    $_SESSION['cover_choices'][$token] = ['path'=>$matches[1],'user'=>$user,'expires'=>$now+1200];
    $photos[] = ['url'=>$url,'author'=>$photo['user']['name'],'username'=>$photo['user']['username'],
        'alt'=>$photo['alt_description'] ?? 'Photo','token'=>$token];
}
reply(['photos'=>$photos]);
