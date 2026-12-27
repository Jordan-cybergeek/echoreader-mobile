<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

$adminId = require_user_id();
$adminQuery = $pdo->prepare('SELECT id, name, email, password_hash, is_admin, is_super_admin, session_version FROM users WHERE id = ?');
$adminQuery->execute([$adminId]);
$admin = $adminQuery->fetch();
if (!$admin || !user_has_permission($adminId,'dashboard.view')) {
    reply(['error' => 'Administrative dashboard access is required.'], 403);
}
function account_admin_reason(array $body): string
{
    $reason = trim((string)($body['reason'] ?? ''));
    if (strlen($reason) < 8 || strlen($reason) > 500) {
        reply(['error' => 'Provide a reason between 8 and 500 characters.'], 422);
    }
    return $reason;
}
function account_admin_audit(PDO $pdo, int $adminId, string $action, ?int $targetId, string $details): void
{
    record_admin_event($pdo,$adminId,$action,$targetId,$details,null,null,true);
}
function account_admin_step_up(array $body): void
{
    if ((int)($_SESSION['admin_stepup_until'] ?? 0) < time()) {
        reply(['error' => 'Additional administrator verification is required.'], 428);
    }
}
function account_admin_mail(PDO $pdo, array $config, ?int $userId, string $to, string $type, string $subject, string $body): bool
{
    $from = trim((string)($config['mail_from'] ?? ''));
    if ($from === '' || !filter_var($from, FILTER_VALIDATE_EMAIL)) {
        $host = preg_replace('/[^a-z0-9.-]/i', '', (string)($_SERVER['SERVER_NAME'] ?? 'localhost'));
        $from = 'no-reply@' . ($host !== '' ? $host : 'localhost');
    }
    $headers = "From: Echo Reader <{$from}>\r\nContent-Type: text/plain; charset=UTF-8\r\n";
    $sent = false;
    $failure = null;
    try {
        $sent = @mail($to, '=?UTF-8?B?' . base64_encode($subject) . '?=', $body, $headers);
        if (!$sent) $failure = 'Mail transport did not accept the message.';
    } catch (Throwable $error) {
        $failure = 'Mail transport failed.';
    }
    $log = $pdo->prepare('INSERT INTO email_delivery (user_id, email, message_type, status, provider, failure_detail) VALUES (?, ?, ?, ?, ?, ?)');
    $log->execute([$userId, $to, $type, $sent ? 'accepted' : 'failed', 'php_mail', $failure]);
    return $sent;
}
function account_admin_token(): string
{
    return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
}
function account_admin_issue_reset(PDO $pdo, array $config, int $userId, string $email, int $adminId): bool
{
    $pdo->prepare('UPDATE password_reset_tokens SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND used_at IS NULL AND revoked_at IS NULL')->execute([$userId]);
    $token = account_admin_token();
    $pdo->prepare('INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, created_by_admin_id) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL 60 MINUTE, ?)')->execute([$userId, hash('sha256', $token), $adminId]);
    $link = account_base_url($config) . '/#reset?token=' . rawurlencode($token);
    return account_admin_mail($pdo, $config, $userId, $email, 'password_reset', 'Reset your Echo Reader password', "An administrator requested a password reset for your Echo Reader account.\n\nUse this one-time link within 60 minutes:\n{$link}\n\nIf you did not expect this email, contact support. Your password is never visible to administrators.");
}

$action = (string)($_GET['action'] ?? 'overview');
$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$permissionByAction = [
    'overview'=>'users.view','profile'=>'users.view','recovery_list'=>'users.recovery','email_center'=>'email.delivery.view',
    'step_up'=>'dashboard.view','create_user'=>'users.create','review_recovery'=>'users.recovery','update_profile'=>'users.edit',
    'set_status'=>'users.status','change_email'=>'users.email','resend_verification'=>'users.email','manual_verify'=>'users.email',
    'trigger_reset'=>'users.recovery','force_reset'=>'users.recovery','force_logout'=>'users.sessions','unlock'=>'users.recovery',
    'add_note'=>'users.notes','delete_user'=>'users.delete','bulk_action'=>'users.bulk',
];
if(isset($permissionByAction[$action])&&!user_has_permission($adminId,$permissionByAction[$action]))reply(['error'=>'You do not have permission to perform this action.','required_permission'=>$permissionByAction[$action]],403);

if ($action === 'step_up' && $method === 'POST') {
    require_same_origin();
    $body = request_body();
    $now=time();
    if((int)($_SESSION['admin_stepup_blocked_until']??0)>$now)reply(['error'=>'Too many administrator verification attempts. Please wait before trying again.'],429);
    $password = (string)($body['password'] ?? '');
    if ($password === '' || !password_verify($password, (string)$admin['password_hash'])) {
        $window=(int)($_SESSION['admin_stepup_window']??0);if($window<$now-900){$_SESSION['admin_stepup_window']=$now;$_SESSION['admin_stepup_failures']=0;}
        $_SESSION['admin_stepup_failures']=(int)($_SESSION['admin_stepup_failures']??0)+1;if($_SESSION['admin_stepup_failures']>=5)$_SESSION['admin_stepup_blocked_until']=$now+900;
        reply(['error' => 'Administrator verification failed.'], 403);
    }
    unset($_SESSION['admin_stepup_failures'],$_SESSION['admin_stepup_window'],$_SESSION['admin_stepup_blocked_until']);
    $_SESSION['admin_stepup_until'] = $now + 300;
    reply(['ok' => true, 'expires_in' => 300]);
}

if ($action === 'overview' && $method === 'GET') {
    $counts = $pdo->query("SELECT
        COUNT(*) AS total_users,
        COALESCE(SUM(account_status = 'active'), 0) AS active_users,
        COALESCE(SUM(created_at >= UTC_TIMESTAMP() - INTERVAL 7 DAY), 0) AS new_registrations,
        COALESCE(SUM(account_status = 'suspended'), 0) AS suspended_accounts,
        COALESCE(SUM(account_status = 'deactivated'), 0) AS deactivated_accounts,
        COALESCE(SUM(email_verified_at IS NULL), 0) AS unverified_emails,
        COALESCE(SUM(account_status = 'active' AND (last_active_at IS NULL OR last_active_at < UTC_TIMESTAMP() - INTERVAL 30 DAY)), 0) AS inactive_users
        FROM users")->fetch();
    $counts['pending_support'] = (int)$pdo->query("SELECT (SELECT COUNT(*) FROM support_tickets WHERE status IN ('open','pending','in_progress','escalated')) + (SELECT COUNT(DISTINCT m.user_id) FROM messages m WHERE m.sender_is_admin=0 AND m.read_by_admin_at IS NULL AND NOT EXISTS (SELECT 1 FROM support_tickets t WHERE t.user_id=m.user_id AND t.status IN ('open','pending','in_progress','escalated')))")->fetchColumn();
    $counts['failed_logins'] = (int)$pdo->query("SELECT COUNT(*) FROM login_history WHERE succeeded = 0 AND created_at >= UTC_TIMESTAMP() - INTERVAL 24 HOUR")->fetchColumn();
    $counts['active_sessions'] = (int)$pdo->query("SELECT COUNT(*) FROM user_sessions WHERE revoked_at IS NULL AND last_seen_at >= UTC_TIMESTAMP() - INTERVAL 30 MINUTE")->fetchColumn();

    $where = [];
    $params = [];
    $q = trim((string)($_GET['q'] ?? ''));
    if ($q !== '') {
        $where[] = "(CAST(u.id AS CHAR) = :user_id OR u.name LIKE :q_name OR u.email LIKE :q_email OR u.username LIKE :q_username)";
        $params[':user_id'] = $q;
        $params[':q_name'] = '%' . $q . '%';
        $params[':q_email'] = '%' . $q . '%';
        $params[':q_username'] = '%' . $q . '%';
    }
    $status = (string)($_GET['status'] ?? '');
    if (in_array($status, ['active', 'suspended', 'deactivated'], true)) { $where[] = 'u.account_status = :status'; $params[':status'] = $status; }
    $role = (string)($_GET['role'] ?? '');
    $roleOptions = $pdo->query('SELECT role_key,display_name FROM roles ORDER BY built_in DESC,display_name')->fetchAll();
    $roleKeys = array_column($roleOptions, 'role_key');
    if ($role !== '' && in_array($role, $roleKeys, true)) { $where[] = 'u.role = :role'; $params[':role'] = $role; }
    $verification = (string)($_GET['verification'] ?? '');
    if ($verification === 'verified') $where[] = 'u.email_verified_at IS NOT NULL';
    if ($verification === 'unverified') $where[] = 'u.email_verified_at IS NULL';
    $from = trim((string)($_GET['date_from'] ?? ''));
    if ($from !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $from)) { $where[] = 'u.created_at >= :date_from'; $params[':date_from'] = $from . ' 00:00:00'; }
    $to = trim((string)($_GET['date_to'] ?? ''));
    if ($to !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) { $where[] = 'u.created_at < DATE_ADD(:date_to, INTERVAL 1 DAY)'; $params[':date_to'] = $to; }
    $sorts = ['registration' => 'u.created_at DESC', 'last_login' => 'u.last_active_at IS NULL, u.last_active_at DESC', 'activity' => 'activity_30d DESC, u.last_active_at IS NULL, u.last_active_at DESC'];
    $sort = (string)($_GET['sort'] ?? 'registration');
    $order = $sorts[$sort] ?? $sorts['registration'];
    $filterSql = $where ? ' WHERE ' . implode(' AND ', $where) : '';
    $countQuery = $pdo->prepare('SELECT COUNT(*) FROM users u' . $filterSql);
    foreach ($params as $key => $value) $countQuery->bindValue($key, $value);
    $countQuery->execute();
    $total = (int)$countQuery->fetchColumn();
    $page = max(1, min(10000, (int)($_GET['page'] ?? 1)));
    $pageSize = 50;
    $offset = ($page - 1) * $pageSize;
    $listSql = "SELECT u.id,u.name,u.username,u.email,u.pending_email,u.role,u.echo_plus,u.account_status,u.email_verified_at,u.force_password_reset,u.created_at,u.last_active_at,u.login_count,
        (SELECT COUNT(*) FROM user_activity a WHERE a.user_id=u.id AND a.created_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY) AS activity_30d,
        (SELECT COUNT(*) FROM user_sessions s WHERE s.user_id=u.id AND s.revoked_at IS NULL AND s.last_seen_at >= UTC_TIMESTAMP() - INTERVAL 30 MINUTE) AS active_sessions,
        (SELECT status FROM email_delivery e WHERE e.user_id=u.id ORDER BY e.id DESC LIMIT 1) AS last_email_status
        FROM users u" . $filterSql . " ORDER BY {$order}, u.id DESC LIMIT :limit OFFSET :offset";
    $list = $pdo->prepare($listSql);
    foreach ($params as $key => $value) $list->bindValue($key, $value);
    $list->bindValue(':limit', $pageSize, PDO::PARAM_INT);
    $list->bindValue(':offset', $offset, PDO::PARAM_INT);
    $list->execute();
    reply(['counts'=>array_map('intval',$counts),'users'=>$list->fetchAll(),'roles'=>$roleOptions,'page'=>$page,'page_size'=>$pageSize,'total'=>$total,'pages'=>max(1,(int)ceil($total/$pageSize))]);
}

if ($action === 'profile' && $method === 'GET') {
    $id = max(0, (int)($_GET['user_id'] ?? 0));
    $query = $pdo->prepare("SELECT id,name,username,email,pending_email,role,account_status,is_super_admin,email_verified_at,force_password_reset,created_at,updated_at,last_active_at,login_count,session_version FROM users WHERE id=?");
    $query->execute([$id]);
    $user = $query->fetch();
    if (!$user) reply(['error'=>'User was not found.'],404);
    $collect = static function (PDO $pdo, string $sql, array $params): array { $q=$pdo->prepare($sql);$q->execute($params);return $q->fetchAll(); };
    $data = ['user'=>$user];
    $data['login_history'] = $collect($pdo,'SELECT succeeded,ip_hash,user_agent,created_at FROM login_history WHERE user_id=? ORDER BY id DESC LIMIT 100',[$id]);
    $data['activity_history'] = $collect($pdo,'SELECT event_type,book_title,created_at FROM user_activity WHERE user_id=? ORDER BY id DESC LIMIT 100',[$id]);
    $data['support_history'] = $collect($pdo,'SELECT id,sender_is_admin,message_body,read_by_admin_at,read_by_user_at,created_at FROM messages WHERE user_id=? ORDER BY id DESC LIMIT 100',[$id]);
    $data['support_tickets'] = $collect($pdo,'SELECT id,subject,category,status,priority,created_at,updated_at,first_response_at,resolved_at,closed_at FROM support_tickets WHERE user_id=? ORDER BY id DESC LIMIT 100',[$id]);
    $data['admin_notes'] = $collect($pdo,"SELECT n.id,n.note,n.created_at,COALESCE(u.name,'Former administrator') AS admin_name FROM admin_notes n LEFT JOIN users u ON u.id=n.admin_id WHERE n.user_id=? ORDER BY n.id DESC",[$id]);
    $data['account_changes'] = $collect($pdo,'SELECT action,details,created_at FROM admin_audit WHERE target_user_id=? ORDER BY id DESC LIMIT 250',[$id]);
    $data['email_history'] = $collect($pdo,'SELECT old_email,new_email,reason,created_at FROM email_history WHERE user_id=? ORDER BY id DESC LIMIT 100',[$id]);
    $data['email_delivery'] = $collect($pdo,'SELECT email,message_type,status,provider,provider_reference,failure_detail,created_at FROM email_delivery WHERE user_id=? ORDER BY id DESC LIMIT 50',[$id]);
    $data['active_sessions'] = $collect($pdo,'SELECT user_agent,ip_hash,started_at,last_seen_at FROM user_sessions WHERE user_id=? AND revoked_at IS NULL AND last_seen_at >= UTC_TIMESTAMP() - INTERVAL 30 MINUTE ORDER BY last_seen_at DESC',[$id]);
    $data['recovery_requests'] = $collect($pdo,'SELECT id,requested_email,contact_email,description,status,identity_method,resolution_reason,reviewed_at,created_at FROM recovery_requests WHERE user_id=? ORDER BY id DESC LIMIT 50',[$id]);
    $data['usage']=null;
    if(user_has_permission($adminId,'ai.usage')){
        $allRow=$collect($pdo,"SELECT COUNT(*) requests,COALESCE(SUM(characters),0) characters,COALESCE(SUM(input_tokens),0) input_tokens,COALESCE(SUM(output_tokens),0) output_tokens,COALESCE(SUM(cost_usd),0) cost_usd,MIN(created_at) first_used,MAX(created_at) last_used FROM ai_usage WHERE user_id=?",[$id]);
        $monthRow=$collect($pdo,"SELECT COUNT(*) requests,COALESCE(SUM(characters),0) characters,COALESCE(SUM(input_tokens),0) input_tokens,COALESCE(SUM(output_tokens),0) output_tokens,COALESCE(SUM(cost_usd),0) cost_usd FROM ai_usage WHERE user_id=? AND created_at>=DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-01')",[$id]);
        $allTime=$allRow[0]??[];$month=$monthRow[0]??[];
        $tts=null;$ai=null;
        try{if(function_exists('subs_usage_snapshot')){$tts=subs_usage_snapshot($pdo,$id,'tts');$ai=subs_usage_snapshot($pdo,$id,'ai');}}catch(Throwable $ignored){}
        $data['usage']=[
            'all_time'=>['requests'=>(int)($allTime['requests']??0),'characters'=>(int)($allTime['characters']??0),'tokens'=>(int)($allTime['input_tokens']??0)+(int)($allTime['output_tokens']??0),'cost_usd'=>round((float)($allTime['cost_usd']??0),4),'first_used'=>$allTime['first_used']??null,'last_used'=>$allTime['last_used']??null],
            'this_month'=>['requests'=>(int)($month['requests']??0),'characters'=>(int)($month['characters']??0),'tokens'=>(int)($month['input_tokens']??0)+(int)($month['output_tokens']??0),'cost_usd'=>round((float)($month['cost_usd']??0),4)],
            'plan'=>['plan_key'=>$tts['plan_key']??($ai['plan_key']??'free'),'tts'=>['used'=>(int)($tts['used']??0),'limit'=>(int)($tts['limit']??0),'remaining'=>(int)($tts['remaining']??0),'resets_at'=>$tts['resets_at']??null],'ai'=>['used'=>(int)($ai['used']??0),'limit'=>(int)($ai['limit']??0),'remaining'=>(int)($ai['remaining']??0),'resets_at'=>$ai['resets_at']??null]],
        ];
    }
    if(!user_has_permission($adminId,'security.view')){$data['login_history']=[];$data['active_sessions']=[];$data['account_changes']=[];}
    if(!user_has_permission($adminId,'support.view')){$data['support_history']=[];$data['support_tickets']=[];}
    if(!user_has_permission($adminId,'users.notes'))$data['admin_notes']=[];
    if(!user_has_permission($adminId,'users.email')&&!user_has_permission($adminId,'email.delivery.view')){$data['email_history']=[];$data['email_delivery']=[];$data['user']['pending_email']=null;}
    if(!user_has_permission($adminId,'users.recovery'))$data['recovery_requests']=[];
    reply($data);
}

if ($action === 'recovery_list' && $method === 'GET') {
    $status = (string)($_GET['status'] ?? 'pending');
    if (!in_array($status,['pending','approved','rejected','all'],true)) $status='pending';
    $where = $status === 'all' ? '' : ' WHERE r.status = ?';
    $q=$pdo->prepare("SELECT r.id,r.user_id,r.requested_email,r.contact_email,r.description,r.status,r.identity_method,r.resolution_reason,r.reviewed_at,r.created_at,u.name,u.username,u.account_status FROM recovery_requests r LEFT JOIN users u ON u.id=r.user_id{$where} ORDER BY r.created_at DESC LIMIT 200");
    $q->execute($status==='all'?[]:[$status]);
    reply(['requests'=>$q->fetchAll()]);
}

if ($action === 'email_center' && $method === 'GET') {
    $rows=$pdo->query("SELECT e.id,e.user_id,e.email,e.message_type,e.status,e.provider,e.provider_reference,e.failure_detail,e.created_at,u.name FROM email_delivery e LEFT JOIN users u ON u.id=e.user_id ORDER BY e.id DESC LIMIT 200")->fetchAll();
    reply(['delivery'=>$rows]);
}

if ($method !== 'POST') reply(['error'=>'Method not allowed.'],405);
require_same_origin();
$body=request_body();
$targetId=max(0,(int)($body['user_id']??0));
$target=null;
if ($targetId>0) { $q=$pdo->prepare('SELECT id,name,username,email,pending_email,role,echo_plus,is_super_admin,account_status,email_verified_at,force_password_reset FROM users WHERE id=?');$q->execute([$targetId]);$target=$q->fetch();if(!$target)reply(['error'=>'User was not found.'],404); }

if ($action === 'create_user') {
    account_admin_step_up($body);$reason=account_admin_reason($body);
    $name=trim((string)($body['name']??''));$username=strtolower(trim((string)($body['username']??'')));$email=strtolower(trim((string)($body['email']??'')));
    $len=function_exists('mb_strlen')?mb_strlen($name,'UTF-8'):strlen($name);
    if($len<1||$len>80||!preg_match('/^[a-zA-Z0-9_]{3,40}$/',$username)||!filter_var($email,FILTER_VALIDATE_EMAIL)||strlen($email)>254)reply(['error'=>'Enter a valid name, username (3–40 letters, numbers or underscores), and email.'],422);
    try{
        $random=password_hash(bin2hex(random_bytes(32)),PASSWORD_DEFAULT);
        $q=$pdo->prepare("INSERT INTO users (name,username,email,password_hash,role,is_admin,account_status,email_verified_at,force_password_reset) VALUES (?,?,?,?,'user',0,'active',NULL,1)");
        $q->execute([$name,$username,$email,$random]);$id=(int)$pdo->lastInsertId();
        $token=account_admin_token();
        $pdo->prepare("INSERT INTO email_verification_tokens (user_id,token_hash,purpose,target_email,expires_at,created_by_admin_id) VALUES (?,?,'verify',?,UTC_TIMESTAMP()+INTERVAL 24 HOUR,?)")->execute([$id,hash('sha256',$token),$email,$adminId]);
        $verify=account_base_url($config).'/?#verify?token='.rawurlencode($token);
        $verifyOk=account_admin_mail($pdo,$config,$id,$email,'email_verification','Verify your Echo Reader email',"An account was created for you. Verify your email address using this one-time link within 24 hours:\n{$verify}\n");
        $resetOk=account_admin_issue_reset($pdo,$config,$id,$email,$adminId);
        account_admin_audit($pdo,$adminId,'user_created',$id,'created by administrator; verification mail '.($verifyOk?'accepted':'failed').'; reset mail '.($resetOk?'accepted':'failed').'; reason='.$reason);
        reply(['ok'=>true,'user_id'=>$id,'email_status'=>$verifyOk&&$resetOk?'accepted':'partial_or_failed']);
    }catch(PDOException $error){if($error->getCode()==='23000')reply(['error'=>'That email or username is already in use.'],409);error_log('Admin account creation failed: '.$error->getMessage());reply(['error'=>'The account could not be created.'],500);}
}

if ($action === 'review_recovery') {
    account_admin_step_up($body);
    $reason=account_admin_reason($body);
    $requestId=max(0,(int)($body['request_id']??0));
    $decision=(string)($body['decision']??'');
    $identity=trim((string)($body['identity_method']??''));
    if(!in_array($decision,['approved','rejected'],true)||strlen($identity)<5||strlen($identity)>120)reply(['error'=>'Record the identity-check method and choose approve or reject.'],422);
    $pdo->beginTransaction();
    try{
        $q=$pdo->prepare("SELECT * FROM recovery_requests WHERE id=? AND status='pending' FOR UPDATE");
        $q->execute([$requestId]);$request=$q->fetch();
        if(!$request){$pdo->rollBack();reply(['error'=>'This recovery request is no longer pending.'],409);}
        if($decision==='approved'&&empty($request['user_id'])){$pdo->rollBack();reply(['error'=>'This request does not match a registered account and cannot be approved.'],422);}
        $oldEmail=null;
        if($decision==='approved'){
            $userQuery=$pdo->prepare('SELECT email,is_super_admin FROM users WHERE id=? FOR UPDATE');$userQuery->execute([(int)$request['user_id']]);$user=$userQuery->fetch();
            if(!$user){$pdo->rollBack();reply(['error'=>'The account was deleted before recovery review.'],409);}
            if((int)$user['is_super_admin']===1&&!user_is_super_admin($adminId)){$pdo->rollBack();reply(['error'=>'Only a Super Admin may review a Super Admin recovery request.'],403);}
            $newEmail=strtolower(trim((string)$request['contact_email']));
            if(!hash_equals(strtolower((string)$user['email']),$newEmail)){
                $conflict=$pdo->prepare('SELECT id FROM users WHERE email=? AND id<>?');$conflict->execute([$newEmail,(int)$request['user_id']]);
                if($conflict->fetch()){$pdo->rollBack();reply(['error'=>'The recovery contact email is already used by another account.'],409);}
                $oldEmail=(string)$user['email'];
                $pdo->prepare('INSERT INTO email_history (user_id,old_email,new_email,changed_by_admin_id,reason) VALUES (?,?,?,?,?)')->execute([(int)$request['user_id'],$oldEmail,$newEmail,$adminId,'Identity verified through account recovery request #'.$requestId]);
                $pdo->prepare('UPDATE users SET email=?,pending_email=NULL,email_verified_at=UTC_TIMESTAMP(),session_version=session_version+1 WHERE id=?')->execute([$newEmail,(int)$request['user_id']]);
            }
        }
        if($decision==='approved'&&$oldEmail!==null)$pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL')->execute([(int)$request['user_id']]);
        $pdo->prepare('UPDATE recovery_requests SET status=?,identity_method=?,resolution_reason=?,reviewed_by_admin_id=?,reviewed_at=UTC_TIMESTAMP() WHERE id=?')->execute([$decision,$identity,$reason,$adminId,$requestId]);
        account_admin_audit($pdo,$adminId,'recovery_'.$decision,$request['user_id']?(int)$request['user_id']:null,'request='.$requestId.'; identity method='.$identity.'; reason='.$reason);
        $pdo->commit();
        $delivery='not_sent';
        if($decision==='approved'){
            $sent=account_admin_issue_reset($pdo,$config,(int)$request['user_id'],(string)$request['contact_email'],$adminId);
            $delivery=$sent?'accepted':'failed';
            if($oldEmail!==null)account_admin_mail($pdo,$config,(int)$request['user_id'],$oldEmail,'recovery_email_changed','Echo Reader recovery completed',"An administrator completed an account recovery and updated the registered email address. If you did not request this, contact support immediately.\n");
        }else{
            $sent=account_admin_mail($pdo,$config,$request['user_id']?(int)$request['user_id']:null,(string)$request['contact_email'],'recovery_rejected','Echo Reader account recovery update',"Your account recovery request was not approved. Contact support if you need help.\n");
            $delivery=$sent?'accepted':'failed';
        }
        reply(['ok'=>true,'delivery'=>$delivery]);
    }catch(Throwable $error){if($pdo->inTransaction())$pdo->rollBack();throw $error;}
}

if (!$target) reply(['error'=>'Choose a user account.'],422);
if (!empty($target['is_super_admin']) && !user_is_super_admin($adminId)) reply(['error'=>'Only a Super Admin may modify a Super Admin account.'],403);
if ($targetId===$adminId && in_array($action,['set_status','delete_user','force_logout','force_reset'],true)) reply(['error'=>'This action cannot be performed on your own administrator account.'],422);

if ($action === 'update_profile') {
    $name=trim((string)($body['name']??''));$username=strtolower(trim((string)($body['username']??'')));$len=function_exists('mb_strlen')?mb_strlen($name,'UTF-8'):strlen($name);
    if($len<1||$len>80||!preg_match('/^[a-zA-Z0-9_]{3,40}$/',$username))reply(['error'=>'Enter a valid display name and username.'],422);
    try{$pdo->prepare('UPDATE users SET name=?,username=? WHERE id=?')->execute([$name,$username,$targetId]);$saved=$pdo->prepare('SELECT state_json FROM user_data WHERE user_id=?');$saved->execute([$targetId]);$state=json_decode((string)$saved->fetchColumn(),true);if(is_array($state)){$state['name']=$name;$json=json_encode($state,JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_UNICODE|JSON_INVALID_UTF8_SUBSTITUTE);if(is_string($json))$pdo->prepare('UPDATE user_data SET state_json=? WHERE user_id=?')->execute([$json,$targetId]);}record_admin_event($pdo,$adminId,'profile_updated',$targetId,'name and username updated',json_encode(['name'=>$target['name'],'username'=>$target['username']]),json_encode(['name'=>$name,'username'=>$username]));reply(['ok'=>true]);}
    catch(PDOException $error){if($error->getCode()==='23000')reply(['error'=>'That username is already in use.'],409);throw $error;}
}
if ($action === 'set_status') {
    account_admin_reason($body);$status=(string)($body['status']??'');
    if(!in_array($status,['active','suspended','deactivated'],true))reply(['error'=>'Choose a valid account status.'],422);
    account_admin_step_up($body);
    $pdo->prepare('UPDATE users SET account_status=?,session_version=session_version+1 WHERE id=?')->execute([$status,$targetId]);
    if($status!=='active')$pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL')->execute([$targetId]);
    record_admin_event($pdo,$adminId,'account_status_changed',$targetId,trim((string)$body['reason']),(string)$target['account_status'],$status);
    reply(['ok'=>true,'status'=>$status]);
}
if ($action === 'change_email') {
    account_admin_step_up($body);$reason=account_admin_reason($body);$email=strtolower(trim((string)($body['email']??'')));
    if(!filter_var($email,FILTER_VALIDATE_EMAIL)||strlen($email)>254)reply(['error'=>'Enter a valid email address.'],422);
    $exists=$pdo->prepare('SELECT id FROM users WHERE email=? AND id<>?');$exists->execute([$email,$targetId]);if($exists->fetch())reply(['error'=>'That email address is already registered.'],409);
    $token=account_admin_token();$pdo->prepare("UPDATE email_verification_tokens SET used_at=UTC_TIMESTAMP() WHERE user_id=? AND purpose='change' AND used_at IS NULL")->execute([$targetId]);
    $pdo->prepare('UPDATE users SET pending_email=? WHERE id=?')->execute([$email,$targetId]);
    $pdo->prepare("INSERT INTO email_verification_tokens (user_id,token_hash,purpose,target_email,expires_at,created_by_admin_id) VALUES (?,?,'change',?,UTC_TIMESTAMP()+INTERVAL 24 HOUR,?)")->execute([$targetId,hash('sha256',$token),$email,$adminId]);
    $link=account_base_url($config).'/?#verify?token='.rawurlencode($token);
    $sent=account_admin_mail($pdo,$config,$targetId,$email,'email_change_verification','Confirm your Echo Reader email change',"An administrator requested an email change for your account. Your current email stays active until the new address is verified.\n\nConfirm the new address within 24 hours:\n{$link}\n");
    record_admin_event($pdo,$adminId,'email_change_requested',$targetId,$reason,(string)$target['email'],$email.' (pending verification; delivery '.($sent?'accepted':'failed').')');
    reply(['ok'=>true,'delivery'=>$sent?'accepted':'failed']);
}
if ($action === 'resend_verification') {
    account_admin_step_up($body);$email=(string)($target['pending_email']?:$target['email']);
    if($target['email_verified_at']&& !$target['pending_email'])reply(['error'=>'This email address is already verified.'],409);
    $purpose=$target['pending_email']?'change':'verify';$token=account_admin_token();$pdo->prepare('UPDATE email_verification_tokens SET used_at=UTC_TIMESTAMP() WHERE user_id=? AND purpose=? AND used_at IS NULL')->execute([$targetId,$purpose]);
    $pdo->prepare('INSERT INTO email_verification_tokens (user_id,token_hash,purpose,target_email,expires_at,created_by_admin_id) VALUES (?,?,?,?,UTC_TIMESTAMP()+INTERVAL 24 HOUR,?)')->execute([$targetId,hash('sha256',$token),$purpose,$email,$adminId]);
    $link=account_base_url($config).'/?#verify?token='.rawurlencode($token);
    $sent=account_admin_mail($pdo,$config,$targetId,$email,$purpose==='change'?'email_change_verification':'email_verification','Verify your Echo Reader email',"Confirm your email address using this one-time link within 24 hours:\n{$link}\n");
    account_admin_audit($pdo,$adminId,'verification_email_resent',$targetId,'delivery '.($sent?'accepted':'failed'));
    reply(['ok'=>true,'delivery'=>$sent?'accepted':'failed']);
}
if ($action === 'manual_verify') {
    account_admin_step_up($body);$reason=account_admin_reason($body);$confirm=strtolower(trim((string)($body['confirm_email']??'')));$verifiedEmail=strtolower((string)($target['pending_email']?:$target['email']));
    if(!hash_equals($verifiedEmail,$confirm))reply(['error'=>'Type the email address you verified exactly to confirm.'],422);
    if($target['pending_email']){$conflict=$pdo->prepare('SELECT id FROM users WHERE email=? AND id<>?');$conflict->execute([$target['pending_email'],$targetId]);if($conflict->fetch())reply(['error'=>'The pending email address is now in use.'],409);$pdo->prepare('INSERT INTO email_history (user_id,old_email,new_email,changed_by_admin_id,reason) VALUES (?,?,?,?,?)')->execute([$targetId,$target['email'],$target['pending_email'],$adminId,$reason]);$pdo->prepare('UPDATE users SET email=pending_email,pending_email=NULL,email_verified_at=UTC_TIMESTAMP(),session_version=session_version+1 WHERE id=?')->execute([$targetId]);$pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL')->execute([$targetId]);}else{$pdo->prepare('UPDATE users SET email_verified_at=UTC_TIMESTAMP() WHERE id=?')->execute([$targetId]);}
    $pdo->prepare("UPDATE email_verification_tokens SET used_at=UTC_TIMESTAMP() WHERE user_id=? AND used_at IS NULL")->execute([$targetId]);
    record_admin_event($pdo,$adminId,'email_manually_verified',$targetId,$reason,(string)$target['email'],$target['pending_email']?(string)$target['pending_email'].' (verified)':(string)$target['email'].' (verified)');
    reply(['ok'=>true]);
}
if ($action === 'trigger_reset' || $action === 'force_reset') {
    account_admin_step_up($body);$reason=account_admin_reason($body);
    if($action==='force_reset'){$pdo->prepare('UPDATE users SET force_password_reset=1,session_version=session_version+1 WHERE id=?')->execute([$targetId]);$pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL')->execute([$targetId]);}
    $sent=account_admin_issue_reset($pdo,$config,$targetId,(string)$target['email'],$adminId);
    record_admin_event($pdo,$adminId,$action==='force_reset'?'password_reset_forced':'password_reset_email_requested',$targetId,$reason,(int)$target['force_password_reset']?'required':'not required',$action==='force_reset'?'required':($sent?'email accepted':'email failed'));
    reply(['ok'=>true,'delivery'=>$sent?'accepted':'failed']);
}
if ($action === 'force_logout') {
    account_admin_step_up($body);$reason=account_admin_reason($body);
    $pdo->prepare('UPDATE users SET session_version=session_version+1 WHERE id=?')->execute([$targetId]);
    $pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL')->execute([$targetId]);
    account_admin_audit($pdo,$adminId,'sessions_revoked',$targetId,$reason);
    reply(['ok'=>true]);
}
if ($action === 'unlock') {
    account_admin_step_up($body);$reason=account_admin_reason($body);
    $hash=hash('sha256',strtolower((string)$target['email']));
    $pdo->prepare('DELETE FROM login_attempts WHERE email_hash=?')->execute([$hash]);
    account_admin_audit($pdo,$adminId,'account_unlocked',$targetId,$reason);
    reply(['ok'=>true]);
}
if ($action === 'add_note') {
    $note=trim((string)($body['note']??''));$length=function_exists('mb_strlen')?mb_strlen($note,'UTF-8'):strlen($note);
    if($length<3||$length>4000)reply(['error'=>'Notes must be between 3 and 4,000 characters.'],422);
    $pdo->prepare('INSERT INTO admin_notes (user_id,admin_id,note) VALUES (?,?,?)')->execute([$targetId,$adminId,$note]);
    account_admin_audit($pdo,$adminId,'admin_note_added',$targetId,'private administrative note added');
    reply(['ok'=>true]);
}
if ($action === 'delete_user') {
    account_admin_step_up($body);$reason=account_admin_reason($body);
    if(!hash_equals((string)$target['email'],trim((string)($body['confirm_email']??'')))||strtoupper(trim((string)($body['confirmation']??'')))!=='DELETE')reply(['error'=>'Type DELETE and the user’s current email to permanently delete this account.'],422);
    record_admin_event($pdo,$adminId,'account_permanently_deleted',$targetId,$reason,json_encode(['email'=>$target['email'],'name'=>$target['name'],'status'=>$target['account_status']]),null);
    $pdo->prepare('DELETE FROM users WHERE id=?')->execute([$targetId]);
    reply(['ok'=>true]);
}

reply(['error'=>'Unknown administrator action.'],404);
