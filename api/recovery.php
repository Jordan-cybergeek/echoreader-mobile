<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

function recovery_send_mail(PDO $pdo,array $config,?int $userId,string $email,string $type,string $subject,string $body): bool
{
    $from=trim((string)($config['mail_from']??''));
    if($from===''||!filter_var($from,FILTER_VALIDATE_EMAIL)){$host=preg_replace('/[^a-z0-9.-]/i','',(string)($_SERVER['SERVER_NAME']??'localhost'));$from='no-reply@'.($host?:'localhost');}
    $sent=@mail($email,'=?UTF-8?B?'.base64_encode($subject).'?=',$body,"From: Echo Reader <{$from}>\r\nContent-Type: text/plain; charset=UTF-8\r\n");
    $pdo->prepare('INSERT INTO email_delivery (user_id,email,message_type,status,provider,failure_detail) VALUES (?,?,?,?,?,?)')->execute([$userId,$email,$type,$sent?'accepted':'failed','php_mail',$sent?null:'Mail transport did not accept the message.']);
    return $sent;
}
function recovery_limit(PDO $pdo,string $action,string $email): void
{
    $ip=(string)($_SERVER['REMOTE_ADDR']??'unknown');$key=hash('sha256',$action."\0".$ip."\0".$email);
    $q=$pdo->prepare('SELECT blocked_until > UTC_TIMESTAMP() FROM login_attempts WHERE attempt_key=?');$q->execute([$key]);
    if((int)$q->fetchColumn()===1)reply(['error'=>'Too many requests. Please wait and try again.'],429);
    $upsert=$pdo->prepare("INSERT INTO login_attempts (attempt_key,email_hash,failures,window_started_at,blocked_until) VALUES (?,?,1,UTC_TIMESTAMP(),NULL)
        ON DUPLICATE KEY UPDATE email_hash=VALUES(email_hash),failures=IF(window_started_at<UTC_TIMESTAMP()-INTERVAL 15 MINUTE,1,failures+1),window_started_at=IF(window_started_at<UTC_TIMESTAMP()-INTERVAL 15 MINUTE,UTC_TIMESTAMP(),window_started_at),blocked_until=IF(failures>=4,UTC_TIMESTAMP()+INTERVAL 15 MINUTE,NULL)");
    $upsert->execute([$key,hash('sha256',$email)]);
}
function recovery_token(): string { return rtrim(strtr(base64_encode(random_bytes(32)),'+/','-_'),'='); }
function recovery_url(string $mode,string $token): string { global $config; return account_base_url($config).'/#'.$mode.'?token='.rawurlencode($token); }

$action=(string)($_GET['action']??'');
if($_SERVER['REQUEST_METHOD']!=='POST')reply(['error'=>'Method not allowed.'],405);
require_same_origin();$body=request_body();

if($action==='request_reset'){
    $email=strtolower(trim((string)($body['email']??'')));
    if(!filter_var($email,FILTER_VALIDATE_EMAIL)||strlen($email)>254)reply(['error'=>'Enter a valid email address.'],422);
    recovery_limit($pdo,'password-reset',$email);
    $q=$pdo->prepare("SELECT id,email FROM users WHERE email=? AND account_status='active'");$q->execute([$email]);$user=$q->fetch();
    if($user){
        $pdo->prepare('UPDATE password_reset_tokens SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND used_at IS NULL AND revoked_at IS NULL')->execute([(int)$user['id']]);
        $token=recovery_token();$pdo->prepare('INSERT INTO password_reset_tokens (user_id,token_hash,expires_at) VALUES (?,?,UTC_TIMESTAMP()+INTERVAL 60 MINUTE)')->execute([(int)$user['id'],hash('sha256',$token)]);
        recovery_send_mail($pdo,$config,(int)$user['id'],$email,'password_reset','Reset your Echo Reader password',"Use this one-time password reset link within 60 minutes:\n".recovery_url('reset',$token)."\n\nIf you did not request this, ignore this email. Administrators cannot see your password.");
    }
    reply(['ok'=>true,'message'=>'If that address belongs to an active account, a reset link has been sent.']);
}
if($action==='request_verification'){
    $email=strtolower(trim((string)($body['email']??'')));
    if(!filter_var($email,FILTER_VALIDATE_EMAIL)||strlen($email)>254)reply(['error'=>'Enter a valid email address.'],422);
    recovery_limit($pdo,'email-verification',$email);
    $q=$pdo->prepare("SELECT id,email,email_verified_at FROM users WHERE email=? AND account_status='active'");$q->execute([$email]);$user=$q->fetch();
    if($user&&!$user['email_verified_at']){
        $pdo->prepare("UPDATE email_verification_tokens SET used_at=UTC_TIMESTAMP() WHERE user_id=? AND purpose='verify' AND used_at IS NULL")->execute([(int)$user['id']]);
        $token=recovery_token();$pdo->prepare("INSERT INTO email_verification_tokens (user_id,token_hash,purpose,target_email,expires_at) VALUES (?,?,'verify',?,UTC_TIMESTAMP()+INTERVAL 24 HOUR)")->execute([(int)$user['id'],hash('sha256',$token),$email]);
        recovery_send_mail($pdo,$config,(int)$user['id'],$email,'email_verification','Verify your Echo Reader email',"Confirm your email address within 24 hours:\n".recovery_url('verify',$token)."\n");
    }
    reply(['ok'=>true,'message'=>'If that address needs verification, a new verification link has been sent.']);
}
if($action==='request_recovery'){
    $email=strtolower(trim((string)($body['email']??'')));$contact=strtolower(trim((string)($body['contact_email']??'')));$description=trim((string)($body['description']??''));
    if(!filter_var($email,FILTER_VALIDATE_EMAIL)||!filter_var($contact,FILTER_VALIDATE_EMAIL)||strlen($email)>254||strlen($contact)>254||strlen($description)<10||strlen($description)>2000)reply(['error'=>'Provide valid email addresses and a recovery description of 10–2,000 characters.'],422);
    recovery_limit($pdo,'account-recovery',$email);
    $find=$pdo->prepare('SELECT id FROM users WHERE email=?');$find->execute([$email]);$userId=$find->fetchColumn();
    $pdo->prepare("INSERT INTO recovery_requests (user_id,requested_email,contact_email,description,status) VALUES (?,?,?,?,'pending')")->execute([$userId?(int)$userId:null,$email,$contact,$description]);
    reply(['ok'=>true,'message'=>'Your recovery request was received. The support team will review it and contact you.']);
}
if($action==='verify_email'){
    $token=trim((string)($body['token']??''));if(strlen($token)<32||strlen($token)>128)reply(['error'=>'This verification link is invalid or expired.'],422);
    $pdo->beginTransaction();
    try{
        $q=$pdo->prepare('SELECT id,user_id,purpose,target_email,created_by_admin_id FROM email_verification_tokens WHERE token_hash=? AND used_at IS NULL AND expires_at>UTC_TIMESTAMP() FOR UPDATE');$q->execute([hash('sha256',$token)]);$row=$q->fetch();
        if(!$row){$pdo->rollBack();reply(['error'=>'This verification link is invalid or expired.'],410);}
        $u=$pdo->prepare('SELECT email,pending_email FROM users WHERE id=? FOR UPDATE');$u->execute([(int)$row['user_id']]);$user=$u->fetch();
        if(!$user){$pdo->rollBack();reply(['error'=>'The account could not be found.'],404);}
        if($row['purpose']==='change'){
            $conflict=$pdo->prepare('SELECT id FROM users WHERE email=? AND id<>?');$conflict->execute([$row['target_email'],(int)$row['user_id']]);
            if($conflict->fetch()){$pdo->rollBack();reply(['error'=>'That email is now in use by another account. Contact support.'],409);}
            $pdo->prepare('INSERT INTO email_history (user_id,old_email,new_email,changed_by_admin_id,reason) VALUES (?,?,?,?,?)')->execute([(int)$row['user_id'],$user['email'],$row['target_email'],$row['created_by_admin_id'],'Verified email change']);
            $pdo->prepare('UPDATE users SET email=?,pending_email=NULL,email_verified_at=UTC_TIMESTAMP(),session_version=session_version+1 WHERE id=?')->execute([$row['target_email'],(int)$row['user_id']]);
        }else{
            if(!hash_equals(strtolower((string)$user['email']),strtolower((string)$row['target_email']))){$pdo->rollBack();reply(['error'=>'This email no longer matches the account. Contact support.'],409);}
            $pdo->prepare('UPDATE users SET email_verified_at=UTC_TIMESTAMP() WHERE id=?')->execute([(int)$row['user_id']]);
        }
        if($row['purpose']==='change')$pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL')->execute([(int)$row['user_id']]);
        $pdo->prepare('UPDATE email_verification_tokens SET used_at=UTC_TIMESTAMP() WHERE id=?')->execute([(int)$row['id']]);
        $pdo->prepare('INSERT INTO admin_audit (admin_id,action,target_user_id,details) VALUES (?,?,?,?)')->execute([(int)($row['created_by_admin_id']??0),'email_verification_completed',(int)$row['user_id'],'completed through one-time email token']);
        $pdo->commit();reply(['ok'=>true,'message'=>'Email address verified. You can now log in.']);
    }catch(Throwable $error){if($pdo->inTransaction())$pdo->rollBack();throw $error;}
}
if($action==='complete_reset'){
    $token=trim((string)($body['token']??''));$password=(string)($body['password']??'');
    if(strlen($password)<10||strlen($password)>72)reply(['error'=>'Choose a password between 10 and 72 characters.'],422);
    if(strlen($token)<32||strlen($token)>128)reply(['error'=>'This reset link is invalid or expired.'],422);
    $pdo->beginTransaction();
    try{
        $q=$pdo->prepare('SELECT id,user_id FROM password_reset_tokens WHERE token_hash=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at>UTC_TIMESTAMP() FOR UPDATE');$q->execute([hash('sha256',$token)]);$row=$q->fetch();
        if(!$row){$pdo->rollBack();reply(['error'=>'This reset link is invalid or expired.'],410);}
        $pdo->prepare('UPDATE users SET password_hash=?,force_password_reset=0,session_version=session_version+1 WHERE id=?')->execute([password_hash($password,PASSWORD_DEFAULT),(int)$row['user_id']]);
        $pdo->prepare('UPDATE password_reset_tokens SET used_at=UTC_TIMESTAMP() WHERE id=?')->execute([(int)$row['id']]);
        $pdo->prepare('UPDATE password_reset_tokens SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND id<>? AND used_at IS NULL AND revoked_at IS NULL')->execute([(int)$row['user_id'],(int)$row['id']]);
        $pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL')->execute([(int)$row['user_id']]);
        $pdo->prepare('INSERT INTO admin_audit (admin_id,action,target_user_id,details) VALUES (0,?,?,?)')->execute(['password_reset_completed',(int)$row['user_id'],'user completed one-time password reset']);
        $pdo->commit();reply(['ok'=>true,'message'=>'Password updated. Please log in with your new password.']);
    }catch(Throwable $error){if($pdo->inTransaction())$pdo->rollBack();throw $error;}
}
if($action==='complete_forced_reset'){
    $userId=require_user_id();$password=(string)($body['password']??'');
    if(strlen($password)<10||strlen($password)>72)reply(['error'=>'Choose a password between 10 and 72 characters.'],422);
    if(empty($_SESSION['password_reset_only']))reply(['error'=>'A forced password reset is not pending.'],409);
    $newHash=password_hash($password,PASSWORD_DEFAULT);$pdo->prepare('UPDATE users SET password_hash=?,force_password_reset=0,session_version=session_version+1 WHERE id=?')->execute([$newHash,$userId]);
    $version=(int)$pdo->query('SELECT session_version FROM users WHERE id='.(int)$userId)->fetchColumn();
    $_SESSION['session_version']=$version;unset($_SESSION['password_reset_only']);
    $currentHash=hash('sha256',session_id());$pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND session_hash<>? AND revoked_at IS NULL')->execute([$userId,$currentHash]);
    $pdo->prepare('UPDATE password_reset_tokens SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND used_at IS NULL AND revoked_at IS NULL')->execute([$userId]);
    $pdo->prepare('INSERT INTO admin_audit (admin_id,action,target_user_id,details) VALUES (0,?,?,?)')->execute(['forced_password_reset_completed',$userId,'user completed administrator-required password reset']);
    reply(['ok'=>true]);
}
reply(['error'=>'Unknown recovery action.'],404);
