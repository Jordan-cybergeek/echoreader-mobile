<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

function auth_send_verification(PDO $pdo, array $config, int $userId, string $email, string $token): bool
{
    $from = trim((string)($config['mail_from'] ?? ''));
    if ($from === '' || !filter_var($from, FILTER_VALIDATE_EMAIL)) {
        $host = preg_replace('/[^a-z0-9.-]/i', '', (string)($_SERVER['SERVER_NAME'] ?? 'localhost'));
        $from = 'no-reply@' . ($host !== '' ? $host : 'localhost');
    }
    $link = account_base_url($config) . '/#verify?token=' . rawurlencode($token);
    $headers = "From: Echo Reader <{$from}>\r\nContent-Type: text/plain; charset=UTF-8\r\n";
    $sent = @mail($email, 'Verify your Echo Reader email', "Confirm your email address within 24 hours:\n{$link}\n", $headers);
    $log = $pdo->prepare('INSERT INTO email_delivery (user_id,email,message_type,status,provider,failure_detail) VALUES (?,?,?,?,?,?)');
    $log->execute([$userId,$email,'email_verification',$sent?'accepted':'failed','php_mail',$sent?null:'Mail transport did not accept the message.']);
    return $sent;
}

$action = (string)($_GET['action'] ?? 'me');
if ($action === 'me' && $_SERVER['REQUEST_METHOD'] === 'GET') {
    $id = (int)($_SESSION['user_id'] ?? 0);
    if ($id < 1) reply(['user'=>null]);
    $query=$pdo->prepare('SELECT id,name,username,email,is_admin,is_super_admin,role,echo_plus,account_status,email_verified_at,force_password_reset,session_version,google_subject FROM users WHERE id=?');
    $query->execute([$id]);$user=$query->fetch();
    if(!$user||$user['account_status']!=='active'||(isset($_SESSION['session_version'])&&(int)$_SESSION['session_version']!==(int)$user['session_version'])){
        $_SESSION=[];reply(['user'=>null]);
    }
    $_SESSION['session_version']=(int)$user['session_version'];
    $permissions=user_permissions($id);$isAdmin=in_array('dashboard.view',$permissions,true);$effective=subs_user_effective($pdo,$id);$planKey=$effective['plan_key'];$planName=$effective['plan']?$effective['plan']['display_name']:ucfirst($planKey);
    $linked=trim((string)($user['google_subject']??''))!=='';
    reply(['user'=>['id'=>(int)$user['id'],'name'=>$user['name'],'username'=>$user['username'],'email'=>$user['email'],'is_admin'=>$isAdmin,'is_super_admin'=>(bool)$user['is_super_admin'],'role'=>$user['role'],'permissions'=>$permissions,'echo_plus'=>((bool)$user['echo_plus']||$planKey!=='free'),'echo_pro_plus'=>$planKey==='pro_plus','plan_key'=>$planKey,'plan_name'=>$planName,'renewal_date'=>$effective['period_end'],'must_reset_password'=>(bool)$user['force_password_reset'],'google_linked'=>$linked]]);
}
if($_SERVER['REQUEST_METHOD']!=='POST')reply(['error'=>'Method not allowed.'],405);
require_same_origin();
if($action==='logout'){
    $logoutUser=(int)($_SESSION['user_id']??0);if($logoutUser>0)$pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE session_hash=?')->execute([hash('sha256',session_id())]);
    $_SESSION=[];
    if(ini_get('session.use_cookies'))setcookie(session_name(),'',[
        'expires'=>time()-42000,'path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Lax',
    ]);
    session_destroy();reply(['ok'=>true]);
}
$body=request_body();$email=strtolower(trim((string)($body['email']??'')));$password=(string)($body['password']??'');
if(($action==='login'||$action==='signup')&&empty($body['agreed']))reply(['error'=>'Tick the box to agree to the Terms & Conditions and Privacy Policy.'],422);
if($action==='signup'){
    $name=trim((string)($body['name']??''));$nameLength=function_exists('mb_strlen')?mb_strlen($name,'UTF-8'):strlen($name);
    if($nameLength<1||$nameLength>80)reply(['error'=>'Enter a display name between 1 and 80 characters.'],422);
    if(!filter_var($email,FILTER_VALIDATE_EMAIL)||strlen($email)>254)reply(['error'=>'Enter a valid email address.'],422);
    if(strlen($password)<10||strlen($password)>72)reply(['error'=>'Choose a password between 10 and 72 characters.'],422);
    try{
        // A typed address does not prove ownership. Promotion happens only after verification.
        $isAdmin=0;
        $local=substr((string)strstr($email,'@',true),0,24);$stem=strtolower(preg_replace('/[^a-z0-9_]/i','',$local));if(strlen($stem)<3)$stem='reader';
        $username=$stem.'_'.strtolower(bin2hex(random_bytes(3)));
        $insert=$pdo->prepare("INSERT INTO users (name,username,email,password_hash,is_admin,role,account_status,email_verified_at,login_count,last_active_at) VALUES (?,?,?,?,?,?,'active',NULL,0,NULL)");
        $insert->execute([$name,$username,$email,password_hash($password,PASSWORD_DEFAULT),$isAdmin,$isAdmin?'admin':'user']);$id=(int)$pdo->lastInsertId();
        $token=rtrim(strtr(base64_encode(random_bytes(32)),'+/','-_'),'=');
        $pdo->prepare("INSERT INTO email_verification_tokens (user_id,token_hash,purpose,target_email,expires_at) VALUES (?,?,'verify',?,UTC_TIMESTAMP()+INTERVAL 24 HOUR)")->execute([$id,hash('sha256',$token),$email]);
        auth_send_verification($pdo,$config,$id,$email,$token);
        reply(['verification_required'=>true,'message'=>'Account created. Check your email for a verification link before logging in.']);
    }catch(PDOException $error){if($error->getCode()==='23000')reply(['error'=>'An account already uses that email. Try logging in.'],409);error_log('Echo Reader signup failed: '.$error->getMessage());reply(['error'=>'We could not create your account right now. Please try again.'],500);}
}
if($action!=='login')reply(['error'=>'Unknown account action.'],404);
if(!filter_var($email,FILTER_VALIDATE_EMAIL)||$password===''||strlen($password)>72)reply(['error'=>'Enter your email and password.'],422);
$rateKey=hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'unknown')."\0".$email);$emailHash=hash('sha256',$email);
$rate=$pdo->prepare('SELECT blocked_until > UTC_TIMESTAMP() FROM login_attempts WHERE attempt_key=?');$rate->execute([$rateKey]);
if((int)$rate->fetchColumn()===1)reply(['error'=>'Too many unsuccessful attempts. Please wait 15 minutes and try again.'],429);
$query=$pdo->prepare('SELECT id,name,username,email,password_hash,is_admin,is_super_admin,role,echo_plus,account_status,email_verified_at,force_password_reset,session_version,google_subject FROM users WHERE email=? LIMIT 1');$query->execute([$email]);$record=$query->fetch();
$ipHash=hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'unknown'));$agent=substr((string)($_SERVER['HTTP_USER_AGENT']??''),0,255);
if(!$record||!password_verify($password,$record['password_hash'])){
    $failed=$pdo->prepare("INSERT INTO login_attempts (attempt_key,email_hash,failures,window_started_at,blocked_until) VALUES (?, ?, 1, UTC_TIMESTAMP(), NULL)
        ON DUPLICATE KEY UPDATE email_hash=VALUES(email_hash),failures=IF(window_started_at<UTC_TIMESTAMP()-INTERVAL 15 MINUTE,1,failures+1),window_started_at=IF(window_started_at<UTC_TIMESTAMP()-INTERVAL 15 MINUTE,UTC_TIMESTAMP(),window_started_at),blocked_until=IF(failures>=4,UTC_TIMESTAMP()+INTERVAL 15 MINUTE,NULL)");
    $failed->execute([$rateKey,$emailHash]);
    $pdo->prepare('INSERT INTO login_history (user_id,email_hash,succeeded,ip_hash,user_agent) VALUES (?,?,0,?,?)')->execute([$record?(int)$record['id']:null,$emailHash,$ipHash,$agent]);
    reply(['error'=>'The email or password is incorrect.'],401);
}
if($record['account_status']!=='active')reply(['error'=>'This account is unavailable. Contact support for assistance.'],403);
if(!$record['email_verified_at'])reply(['error'=>'Verify your email before logging in. You can request a new verification link from support.'],403);
$pdo->prepare('DELETE FROM login_attempts WHERE attempt_key=?')->execute([$rateKey]);
$id=(int)$record['id'];$permissions=user_permissions($id);$isAdmin=in_array('dashboard.view',$permissions,true);
$pdo->prepare("UPDATE users SET login_count=login_count+1,last_active_at=UTC_TIMESTAMP() WHERE id=?")->execute([$id]);
$pdo->prepare('INSERT INTO login_history (user_id,email_hash,succeeded,ip_hash,user_agent) VALUES (?,?,1,?,?)')->execute([$id,$emailHash,$ipHash,$agent]);
session_regenerate_id(true);$_SESSION['user_id']=$id;$_SESSION['session_version']=(int)$record['session_version'];
if((int)$record['force_password_reset']===1)$_SESSION['password_reset_only']=1;
$effective=subs_user_effective($pdo,$id);$planKey=$effective['plan_key'];$planName=$effective['plan']?$effective['plan']['display_name']:ucfirst($planKey);$linked=trim((string)($record['google_subject']??''))!=='';
reply(['user'=>['id'=>$id,'name'=>$record['name'],'username'=>$record['username'],'email'=>$email,'is_admin'=>$isAdmin,'is_super_admin'=>(bool)$record['is_super_admin'],'role'=>$record['role'],'permissions'=>$permissions,'echo_plus'=>((bool)$record['echo_plus']||$planKey!=='free'),'echo_pro_plus'=>$planKey==='pro_plus','plan_key'=>$planKey,'plan_name'=>$planName,'renewal_date'=>$effective['period_end'],'must_reset_password'=>(bool)$record['force_password_reset'],'google_linked'=>$linked]]);
