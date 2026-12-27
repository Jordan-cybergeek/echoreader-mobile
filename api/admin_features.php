<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';

$actorId=require_user_id();
$action=(string)($_GET['action']??'');
$permissions=[
    'roles'=>'roles.view','role_history'=>'roles.view','role_save'=>'roles.manage','role_permission'=>'roles.manage','role_assign'=>'roles.assign',
    'tickets'=>'support.view',
    'ticket_update'=>'support.manage','ticket_note'=>'support.notes','notifications'=>'notifications.send','notification_send'=>'notifications.send',
    'analytics'=>'analytics.view','export_csv'=>'analytics.export','security'=>'security.view','revoke_session'=>'security.sessions',
    'user_health'=>'users.view','bulk_users'=>'users.bulk','moderation_warning'=>'users.warn','moderation_restrict'=>'users.restrict','moderation_history'=>'users.warn',
    'impersonate_start'=>'security.impersonate','impersonate_view'=>'security.impersonate','impersonate_end'=>'security.impersonate',
    'ai_usage'=>'ai.usage','ai_usage_export'=>'ai.usage','ai_settings'=>'ai.usage','ai_settings_save'=>'ai.manage','ai_voice_test'=>'ai.manage',
];
if(isset($permissions[$action])&&!user_has_permission($actorId,$permissions[$action]))reply(['error'=>'You do not have permission to perform this action.','required_permission'=>$permissions[$action]],403);
$method=strtoupper((string)($_SERVER['REQUEST_METHOD']??'GET'));
if($method==='POST') { require_same_origin(); $body=request_body(); }
else $body=[];

function feature_audit(int $actorId,string $action,?int $target,string $reason='',?string $old=null,?string $new=null): void
{
    global $pdo;
    record_admin_event($pdo,$actorId,$action,$target,$reason,$old,$new,true);
}
function feature_step_up(): void
{
    if((int)($_SESSION['admin_stepup_until']??0)<time())reply(['error'=>'Additional administrator verification is required.'],428);
}
function feature_text(string $value,int $min,int $max,string $message): string
{
    $value=trim($value);$len=function_exists('mb_strlen')?mb_strlen($value,'UTF-8'):strlen($value);
    if($len<$min||$len>$max)reply(['error'=>$message],422);
    return $value;
}
function feature_role_id(string $key): int
{
    global $pdo;
    $q=$pdo->prepare('SELECT id FROM roles WHERE role_key=?');$q->execute([$key]);return (int)$q->fetchColumn();
}
function feature_role_permissions(int $roleId): array
{
    global $pdo;
    $q=$pdo->prepare('SELECT permission_key FROM role_permissions WHERE role_id=? ORDER BY permission_key');$q->execute([$roleId]);return $q->fetchAll(PDO::FETCH_COLUMN,0);
}
function feature_notify_user(int $actorId,int $userId,string $title,string $message,string $type='announcement'): void
{
    global $pdo;
    $pdo->prepare('INSERT INTO platform_notifications (title,message,notification_type,audience_description,status,created_by_admin_id,recipient_count) VALUES (?,?,?,? ,\'sent\',?,1)')->execute([$title,$message,$type,'User #'.$userId,$actorId]);
    $notice=(int)$pdo->lastInsertId();$pdo->prepare("INSERT INTO user_notifications (notification_id,user_id,delivery_status,delivered_at) VALUES (?,?,'delivered',UTC_TIMESTAMP())")->execute([$notice,$userId]);
}
function feature_target(int $id): array
{
    global $pdo;
    $q=$pdo->prepare('SELECT id,name,email,role,account_status,is_admin,is_super_admin,echo_plus FROM users WHERE id=?');$q->execute([$id]);$user=$q->fetch();
    if(!$user)reply(['error'=>'User was not found.'],404);
    return $user;
}

if($action==='roles'&&$method==='GET'){
    $roles=$pdo->query("SELECT r.id,r.role_key,r.display_name,r.built_in,COUNT(DISTINCT ur.user_id) AS member_count FROM roles r LEFT JOIN user_roles ur ON ur.role_id=r.id GROUP BY r.id ORDER BY r.built_in DESC,r.display_name")->fetchAll();
    foreach($roles as &$role){$role['permissions']=feature_role_permissions((int)$role['id']);$role['member_count']=(int)$role['member_count'];}unset($role);
    $perms=$pdo->query('SELECT permission_key,description FROM permissions ORDER BY permission_key')->fetchAll();
    reply(['roles'=>$roles,'permissions'=>$perms,'can_manage'=>user_has_permission($actorId,'roles.manage'),'can_assign'=>user_has_permission($actorId,'roles.assign')]);
}
if($action==='role_history'&&$method==='GET'){
    $q=$pdo->query("SELECT h.id,h.action,h.permission_key,h.reason,h.previous_value,h.new_value,h.ip_hash,h.created_at,a.name AS actor_name,r.display_name AS role_name,u.name AS target_name,u.id AS target_user_id FROM permission_history h LEFT JOIN users a ON a.id=h.actor_user_id LEFT JOIN roles r ON r.id=h.role_id LEFT JOIN users u ON u.id=h.target_user_id ORDER BY h.id DESC LIMIT 300");
    reply(['history'=>$q->fetchAll()]);
}
if($action==='role_save'&&$method==='POST'){
    feature_step_up();$reason=feature_text((string)($body['reason']??''),8,500,'Add a reason between 8 and 500 characters.');
    $roleId=max(0,(int)($body['role_id']??0));$name=feature_text((string)($body['display_name']??''),2,80,'Role name must be 2–80 characters.');
    if($roleId<1){$key=strtolower(trim((string)($body['role_key']??'')));if(!preg_match('/^[a-z][a-z0-9_]{2,47}$/',$key))reply(['error'=>'Use a role key with 3–48 lowercase letters, numbers or underscores.'],422);
        $pdo->prepare('INSERT INTO roles (role_key,display_name,built_in,created_by_admin_id) VALUES (?,?,0,?)')->execute([$key,$name,$actorId]);$roleId=(int)$pdo->lastInsertId();
        $pdo->prepare("INSERT INTO permission_history (actor_user_id,role_id,action,reason,ip_hash,new_value) VALUES (?,?,'role_created',?,?,?)")->execute([$actorId,$roleId,$reason,hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'unknown')),$name]);
        feature_audit($actorId,'role_created',null,$reason,null,$name);reply(['ok'=>true,'role_id'=>$roleId]);
    }
    $q=$pdo->prepare('SELECT role_key,display_name,built_in FROM roles WHERE id=?');$q->execute([$roleId]);$old=$q->fetch();if(!$old)reply(['error'=>'Role was not found.'],404);
    if((int)$old['built_in']===1)reply(['error'=>'Built-in role names cannot be renamed. You can edit their permissions.'],422);
    $pdo->prepare('UPDATE roles SET display_name=? WHERE id=?')->execute([$name,$roleId]);
    $pdo->prepare("INSERT INTO permission_history (actor_user_id,role_id,action,reason,ip_hash,previous_value,new_value) VALUES (?,?,'role_renamed',?,?,?,?)")->execute([$actorId,$roleId,$reason,hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'unknown')),$old['display_name'],$name]);
    feature_audit($actorId,'role_renamed',null,$reason,$old['display_name'],$name);reply(['ok'=>true]);
}
if($action==='role_permission'&&$method==='POST'){
    feature_step_up();$reason=feature_text((string)($body['reason']??''),8,500,'Add a reason between 8 and 500 characters.');$roleId=max(0,(int)($body['role_id']??0));$permission=(string)($body['permission_key']??'');$grant=filter_var($body['granted']??false,FILTER_VALIDATE_BOOLEAN);
    $roleQ=$pdo->prepare('SELECT role_key FROM roles WHERE id=?');$roleQ->execute([$roleId]);$roleKey=(string)$roleQ->fetchColumn();if($roleKey==='')reply(['error'=>'Role was not found.'],404);
    $valid=$pdo->prepare('SELECT permission_key FROM permissions WHERE permission_key=?');$valid->execute([$permission]);if(!$valid->fetchColumn())reply(['error'=>'Permission was not found.'],422);
    if($grant&&!user_is_super_admin($actorId)&&!user_has_permission($actorId,$permission))reply(['error'=>'You cannot grant permissions you do not hold.'],403);
    $old=feature_role_permissions($roleId);$had=in_array($permission,$old,true);
    if($grant&&!$had)$pdo->prepare('INSERT INTO role_permissions (role_id,permission_key,granted_by_admin_id) VALUES (?,?,?)')->execute([$roleId,$permission,$actorId]);
    if(!$grant&&$had)$pdo->prepare('DELETE FROM role_permissions WHERE role_id=? AND permission_key=?')->execute([$roleId,$permission]);
    $new=$grant?'granted':'removed';$pdo->prepare('INSERT INTO permission_history (actor_user_id,role_id,permission_key,action,reason,previous_value,new_value,ip_hash) VALUES (?,?,?,?,?,?,?,?)')->execute([$actorId,$roleId,$permission,$new,$reason,$had?'granted':'removed',$new,hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'unknown'))]);
    feature_audit($actorId,'role_permission_'.$new,null,$reason,$had?'granted':'removed',$new);reply(['ok'=>true]);
}
if($action==='role_assign'&&$method==='POST'){
    feature_step_up();$reason=feature_text((string)($body['reason']??''),8,500,'Add a reason between 8 and 500 characters.');$targetId=max(0,(int)($body['user_id']??0));$roleId=max(0,(int)($body['role_id']??0));$target=feature_target($targetId);
    if($targetId===$actorId)reply(['error'=>'You cannot change your own role assignment.'],403);
    if(!empty($target['is_super_admin'])&&!user_is_super_admin($actorId))reply(['error'=>'Only a Super Admin may change a Super Admin role.'],403);
    $q=$pdo->prepare('SELECT role_key,display_name FROM roles WHERE id=?');$q->execute([$roleId]);$role=$q->fetch();if(!$role)reply(['error'=>'Role was not found.'],404);
    if($role['role_key']==='super_admin'&&!user_is_super_admin($actorId))reply(['error'=>'Only a Super Admin can grant the Super Admin role.'],403);
    if($role['role_key']==='admin'&&!user_is_super_admin($actorId))reply(['error'=>'Only a Super Admin can grant the Admin role.'],403);
    $previousQ=$pdo->prepare('SELECT r.id,r.role_key FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=?');$previousQ->execute([$targetId]);$previous=$previousQ->fetchAll();
    $granted=feature_role_permissions($roleId);$actorPermissions=user_permissions($actorId);$additional=array_diff($granted,$actorPermissions);
    if($targetId===$actorId&&$additional)reply(['error'=>'You cannot grant yourself additional privileges.'],403);
    $pdo->beginTransaction();try{
        $pdo->prepare('DELETE FROM user_roles WHERE user_id=?')->execute([$targetId]);$pdo->prepare('INSERT INTO user_roles (user_id,role_id,assigned_by_user_id) VALUES (?,?,?)')->execute([$targetId,$roleId,$actorId]);
        $pdo->prepare("UPDATE users SET role=?,is_admin=?,is_super_admin=IF(?='super_admin',1,0),echo_plus=CASE WHEN ? IN ('premium_user','pro_plus_user') THEN 1 WHEN ? IN ('standard_user','restricted_user') THEN 0 ELSE echo_plus END,session_version=session_version+1 WHERE id=?")->execute([$role['role_key'],in_array('dashboard.view',$granted,true)?1:0,$role['role_key'],$role['role_key'],$role['role_key'],$targetId]);
        $pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL')->execute([$targetId]);
        $oldJson=json_encode(array_column($previous,'role_key'));$newJson=json_encode([$role['role_key']]);
        $pdo->prepare("INSERT INTO permission_history (actor_user_id,target_user_id,role_id,action,reason,previous_value,new_value,ip_hash) VALUES (?,?,?,'role_assigned',?,?,?,?)")->execute([$actorId,$targetId,$roleId,$reason,$oldJson,$newJson,hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'unknown'))]);
        feature_audit($actorId,'role_assigned',$targetId,$reason,$oldJson,$newJson);$pdo->commit();reply(['ok'=>true]);
    }catch(Throwable $error){if($pdo->inTransaction())$pdo->rollBack();throw $error;}
}

$ticketCategories=['login','password','email','recovery','payment','technical','feature','security','general'];
$ticketStatuses=['open','pending','in_progress','escalated','resolved','closed'];
$ticketPriorities=['low','normal','high','urgent'];
if($action==='my_tickets'&&$method==='GET'){$q=$pdo->prepare('SELECT id,subject,category,status,priority,created_at,updated_at FROM support_tickets WHERE user_id=? ORDER BY id DESC LIMIT 100');$q->execute([$actorId]);reply(['tickets'=>$q->fetchAll()]);}
if($action==='tickets'&&$method==='GET'){
    $status=(string)($_GET['status']??'all');$where='';$params=[];if(in_array($status,$ticketStatuses,true)){$where='WHERE t.status=?';$params[]=$status;}
    $q=$pdo->prepare("SELECT t.*,u.name AS user_name,u.email,a.name AS assigned_name,(SELECT COUNT(*) FROM support_ticket_messages m WHERE m.ticket_id=t.id) AS message_count,(SELECT MIN(TIMESTAMPDIFF(MINUTE,t0.created_at,t0.first_response_at)) FROM support_tickets t0 WHERE t0.id=t.id) AS first_response_minutes FROM support_tickets t LEFT JOIN users u ON u.id=t.user_id LEFT JOIN users a ON a.id=t.assigned_admin_id {$where} ORDER BY FIELD(t.priority,'urgent','high','normal','low'),t.updated_at DESC LIMIT 300");$q->execute($params);reply(['tickets'=>$q->fetchAll(),'statuses'=>$ticketStatuses,'categories'=>$ticketCategories,'priorities'=>$ticketPriorities]);
}
if($action==='ticket_view'&&$method==='GET'){
    $id=max(0,(int)($_GET['ticket_id']??0));$q=$pdo->prepare('SELECT t.*,u.name AS user_name,u.email,a.name AS assigned_name FROM support_tickets t JOIN users u ON u.id=t.user_id LEFT JOIN users a ON a.id=t.assigned_admin_id WHERE t.id=?');$q->execute([$id]);$ticket=$q->fetch();if(!$ticket)reply(['error'=>'Ticket was not found.'],404);
    $isOwner=(int)$ticket['user_id']===$actorId;if(!$isOwner&&!user_has_permission($actorId,'support.view'))reply(['error'=>'You cannot view this ticket.'],403);
    $m=$pdo->prepare('SELECT m.id,m.sender_id,m.message_body,m.is_admin,m.created_at,u.name AS sender_name FROM support_ticket_messages m JOIN users u ON u.id=m.sender_id WHERE m.ticket_id=? ORDER BY m.id');$m->execute([$id]);
    $n=[];if(user_has_permission($actorId,'support.notes')){$nq=$pdo->prepare('SELECT n.id,n.note,n.created_at,u.name AS admin_name FROM support_ticket_notes n JOIN users u ON u.id=n.admin_id WHERE n.ticket_id=? ORDER BY n.id DESC');$nq->execute([$id]);$n=$nq->fetchAll();}
    reply(['ticket'=>$ticket,'messages'=>$m->fetchAll(),'notes'=>$n]);
}
if($action==='ticket_create'&&$method==='POST'){
    $targetId=max(0,(int)($body['user_id']??$actorId));$isForUser=$targetId!==$actorId;if($isForUser&&!user_has_permission($actorId,'support.create'))reply(['error'=>'You cannot create tickets for other users.'],403);
    $user=feature_target($targetId);$subject=feature_text((string)($body['subject']??''),3,180,'Ticket subject must be 3–180 characters.');$message=feature_text((string)($body['message']??''),1,5000,'Add a message of up to 5,000 characters.');$category=(string)($body['category']??'general');if(!in_array($category,$ticketCategories,true))reply(['error'=>'Choose a valid ticket category.'],422);
    $pdo->beginTransaction();try{$pdo->prepare("INSERT INTO support_tickets (user_id,created_by_user_id,subject,category,status,priority,updated_at) VALUES (?,?,?,?,'open','normal',UTC_TIMESTAMP())")->execute([$targetId,$actorId,$subject,$category]);$id=(int)$pdo->lastInsertId();$pdo->prepare('INSERT INTO support_ticket_messages (ticket_id,sender_id,message_body,is_admin) VALUES (?,?,?,?)')->execute([$id,$actorId,$message,$isForUser?1:0]);$pdo->commit();if($isForUser){feature_notify_user($actorId,$targetId,'Support ticket created','#'.$id.' · '.$subject,'announcement');feature_audit($actorId,'support_ticket_created',$targetId,(string)($body['reason']??'Created for user'));}reply(['ok'=>true,'ticket_id'=>$id]);}catch(Throwable $error){if($pdo->inTransaction())$pdo->rollBack();throw $error;}
}
if($action==='ticket_reply'&&$method==='POST'){
    $id=max(0,(int)($body['ticket_id']??0));$message=feature_text((string)($body['message']??''),1,5000,'Reply must be 1–5,000 characters.');$q=$pdo->prepare('SELECT user_id,status,first_response_at FROM support_tickets WHERE id=?');$q->execute([$id]);$ticket=$q->fetch();if(!$ticket)reply(['error'=>'Ticket was not found.'],404);
    $isStaff=user_has_permission($actorId,'support.respond');if(!$isStaff&&(int)$ticket['user_id']!==$actorId)reply(['error'=>'You cannot reply to this ticket.'],403);if($ticket['status']==='closed')reply(['error'=>'Reopen the ticket before replying.'],409);
    $pdo->prepare('INSERT INTO support_ticket_messages (ticket_id,sender_id,message_body,is_admin) VALUES (?,?,?,?)')->execute([$id,$actorId,$message,$isStaff?1:0]);$pdo->prepare("UPDATE support_tickets SET updated_at=UTC_TIMESTAMP(),first_response_at=IF(?=1 AND first_response_at IS NULL,UTC_TIMESTAMP(),first_response_at),status=IF(?=1 AND status IN ('open','pending'),'in_progress',status) WHERE id=?")->execute([$isStaff?1:0,$isStaff?1:0,$id]);
    if($isStaff){feature_notify_user($actorId,(int)$ticket['user_id'],'Support replied','There is a new reply on support ticket #'.$id,'announcement');feature_audit($actorId,'support_ticket_replied',(int)$ticket['user_id'],'Ticket #'.$id);}reply(['ok'=>true]);
}
if($action==='ticket_update'&&$method==='POST'){
    $id=max(0,(int)($body['ticket_id']??0));$reason=feature_text((string)($body['reason']??''),5,500,'Add a reason of 5–500 characters.');$q=$pdo->prepare('SELECT user_id,status,priority,category,assigned_admin_id FROM support_tickets WHERE id=?');$q->execute([$id]);$old=$q->fetch();if(!$old)reply(['error'=>'Ticket was not found.'],404);
    $status=(string)($body['status']??$old['status']);$priority=(string)($body['priority']??$old['priority']);$category=(string)($body['category']??$old['category']);$assigned=max(0,(int)($body['assigned_admin_id']??$old['assigned_admin_id']));
    if(!in_array($status,$ticketStatuses,true)||!in_array($priority,$ticketPriorities,true)||!in_array($category,$ticketCategories,true))reply(['error'=>'Invalid ticket status, priority or category.'],422);
    if($assigned>0){if(!user_has_permission($actorId,'support.assign'))reply(['error'=>'You cannot assign tickets.'],403);$check=$pdo->prepare('SELECT id FROM users WHERE id=?');$check->execute([$assigned]);if(!$check->fetchColumn())reply(['error'=>'Assigned administrator was not found.'],404);if(!user_has_permission($assigned,'support.respond'))reply(['error'=>'Assign the ticket to a user with support response permissions.'],422);}else $assigned=null;
    $pdo->prepare("UPDATE support_tickets SET status=?,priority=?,category=?,assigned_admin_id=?,escalated_at=IF(?='escalated' AND escalated_at IS NULL,UTC_TIMESTAMP(),escalated_at),resolved_at=IF(?='resolved',COALESCE(resolved_at,UTC_TIMESTAMP()),IF(? IN ('open','pending','in_progress','escalated'),NULL,resolved_at)),closed_at=IF(?='closed',COALESCE(closed_at,UTC_TIMESTAMP()),IF(?<>'closed',NULL,closed_at)),updated_at=UTC_TIMESTAMP() WHERE id=?")->execute([$status,$priority,$category,$assigned,$status,$status,$status,$status,$status,$id]);
    feature_audit($actorId,'support_ticket_updated',(int)$old['user_id'],$reason,json_encode($old),json_encode(['status'=>$status,'priority'=>$priority,'category'=>$category,'assigned_admin_id'=>$assigned]));reply(['ok'=>true]);
}
if($action==='ticket_note'&&$method==='POST'){
    $id=max(0,(int)($body['ticket_id']??0));$note=feature_text((string)($body['note']??''),3,4000,'Internal note must be 3–4,000 characters.');$q=$pdo->prepare('SELECT user_id FROM support_tickets WHERE id=?');$q->execute([$id]);$uid=(int)$q->fetchColumn();if(!$uid)reply(['error'=>'Ticket was not found.'],404);
    $pdo->prepare('INSERT INTO support_ticket_notes (ticket_id,admin_id,note) VALUES (?,?,?)')->execute([$id,$actorId,$note]);feature_audit($actorId,'support_ticket_note_added',$uid,'Ticket #'.$id);reply(['ok'=>true]);
}

if($action==='notifications'&&$method==='GET'){
    $q=$pdo->query('SELECT n.*,u.name AS creator_name FROM platform_notifications n LEFT JOIN users u ON u.id=n.created_by_admin_id ORDER BY n.id DESC LIMIT 200');reply(['notifications'=>$q->fetchAll()]);
}
if($action==='notification_send'&&$method==='POST'){
    feature_step_up();$title=feature_text((string)($body['title']??''),3,160,'Title must be 3–160 characters.');$message=feature_text((string)($body['message']??''),3,5000,'Message must be 3–5,000 characters.');$type=(string)($body['type']??'announcement');$allowed=['announcement','maintenance','verification','policy','suspension_warning','welcome','security'];if(!in_array($type,$allowed,true))reply(['error'=>'Choose a valid notification type.'],422);
    $target=(string)($body['target']??'all');$roleKey=trim((string)($body['role']??''));$status=trim((string)($body['account_status']??''));$ids=array_values(array_unique(array_filter(array_map('intval',(array)($body['user_ids']??[])),static fn(int $id):bool=>$id>0)));
    $where=[];$params=[];$label='All users';if($target==='selected'&&$ids){$where[]='u.id IN ('.implode(',',array_fill(0,count($ids),'?')).')';array_push($params,...$ids);$label=count($ids).' selected users';}
    elseif($target==='role'&&$roleKey!==''){$where[]='EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.role_key=?)';$params[]=$roleKey;$label='Role: '.$roleKey;}
    elseif($target==='status'&&in_array($status,['active','suspended','deactivated'],true)){$where[]='u.account_status=?';$params[]=$status;$label='Status: '.$status;}
    elseif($target!=='all')reply(['error'=>'Choose a valid notification audience.'],422);
    $recipientQuery=$pdo->prepare('SELECT u.id FROM users u'.($where?' WHERE '.implode(' AND ',$where):''));$recipientQuery->execute($params);$recipients=array_map('intval',$recipientQuery->fetchAll(PDO::FETCH_COLUMN,0));$count=count($recipients);
    if($count===0)reply(['error'=>'That audience has no matching accounts.'],422);if($count>100&&!filter_var($body['confirm_large']??false,FILTER_VALIDATE_BOOLEAN))reply(['error'=>'This will notify '.$count.' users. Confirm the large audience before sending.','recipient_count'=>$count],428);
    if(!empty($body['scheduled_at']))reply(['error'=>'Scheduled delivery is unavailable until a hosting scheduler is configured. Send now or configure a scheduler first.'],422);
    $pdo->beginTransaction();try{$pdo->prepare("INSERT INTO platform_notifications (title,message,notification_type,audience_description,status,created_by_admin_id,recipient_count) VALUES (?,?,?,?,'sent',?,?)")->execute([$title,$message,$type,$label,$actorId,$count]);$noticeId=(int)$pdo->lastInsertId();$insert=$pdo->prepare("INSERT INTO user_notifications (notification_id,user_id,delivery_status,delivered_at) VALUES (?,?, 'delivered', UTC_TIMESTAMP())");foreach($recipients as $uid)$insert->execute([$noticeId,$uid]);$pdo->commit();feature_audit($actorId,'notification_sent',null,$label.'; recipients='.$count.'; type='.$type);reply(['ok'=>true,'notification_id'=>$noticeId,'recipient_count'=>$count]);}catch(Throwable $error){if($pdo->inTransaction())$pdo->rollBack();throw $error;}
}

if($action==='analytics'&&$method==='GET'||$action==='export_csv'&&$method==='GET'){
    $from=(string)($_GET['date_from']??gmdate('Y-m-d',strtotime('-30 days')));$to=(string)($_GET['date_to']??gmdate('Y-m-d'));$role=(string)($_GET['role']??'');$status=(string)($_GET['status']??'');
    if(!preg_match('/^\d{4}-\d{2}-\d{2}$/',$from)||!preg_match('/^\d{4}-\d{2}-\d{2}$/',$to)||$to<$from||strtotime($to)-strtotime($from)>366*86400)reply(['error'=>'Choose a valid date range up to one year.'],422);
    $filters=['u.created_at>=?','u.created_at<DATE_ADD(?,INTERVAL 1 DAY)'];$params=[$from,$to];if($role!==''){$filters[]='EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.role_key=?)';$params[]=$role;}if(in_array($status,['active','suspended','deactivated'],true)){$filters[]='u.account_status=?';$params[]=$status;}$where=implode(' AND ',$filters);
    if($action==='export_csv'){
        $q=$pdo->prepare("SELECT u.id,u.name,u.username,u.email,u.role,u.account_status,u.email_verified_at,u.created_at,u.last_active_at,u.login_count FROM users u WHERE {$where} ORDER BY u.created_at DESC LIMIT 10000");$q->execute($params);$rows=$q->fetchAll();feature_audit($actorId,'analytics_csv_export',null,'range='.$from.'..'.$to.'; rows='.count($rows));header_remove('Content-Type');header('Content-Type: text/csv; charset=utf-8');header('Content-Disposition: attachment; filename=echo-reader-report.csv');$out=fopen('php://output','w');fputcsv($out,['User ID','Name','Username','Email','Role','Account status','Email verified','Registered','Last active','Login count']);foreach($rows as $row)fputcsv($out,[(int)$row['id'],$row['name'],$row['username'],$row['email'],$row['role'],$row['account_status'],$row['email_verified_at']?'Yes':'No',$row['created_at'],$row['last_active_at'],$row['login_count']]);fclose($out);exit;
    }
    $q=$pdo->prepare("SELECT COUNT(*) total,COALESCE(SUM(u.account_status='active'),0) active,COALESCE(SUM(u.account_status='suspended'),0) suspended,COALESCE(SUM(u.email_verified_at IS NOT NULL),0) verified,COALESCE(SUM(u.last_active_at>=UTC_TIMESTAMP()-INTERVAL 30 DAY),0) active_30d FROM users u WHERE {$where}");$q->execute($params);$summary=$q->fetch();
    $daily=$pdo->prepare("SELECT DATE(u.created_at) day,COUNT(*) registrations,COALESCE(SUM(u.email_verified_at IS NOT NULL),0) verified FROM users u WHERE {$where} GROUP BY DATE(u.created_at) ORDER BY day");$daily->execute($params);
    $login=$pdo->prepare('SELECT COUNT(*) total,COALESCE(SUM(succeeded=0),0) failed,COALESCE(SUM(succeeded=1),0) succeeded FROM login_history WHERE created_at>=? AND created_at<DATE_ADD(?,INTERVAL 1 DAY)');$login->execute([$from,$to]);
    $ticketFilters=['t.created_at>=?','t.created_at<DATE_ADD(?,INTERVAL 1 DAY)'];$ticketParams=[$from,$to];if($role!==''){$ticketFilters[]='EXISTS(SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND r.role_key=?)';$ticketParams[]=$role;}if(in_array($status,['active','suspended','deactivated'],true)){$ticketFilters[]='u.account_status=?';$ticketParams[]=$status;}$tickets=$pdo->prepare("SELECT COUNT(*) total,COALESCE(SUM(t.status IN ('open','pending','in_progress','escalated')),0) pending,COALESCE(AVG(TIMESTAMPDIFF(MINUTE,t.created_at,t.first_response_at)),0) avg_first_response_minutes FROM support_tickets t JOIN users u ON u.id=t.user_id WHERE ".implode(' AND ',$ticketFilters));$tickets->execute($ticketParams);
    reply(['filters'=>['date_from'=>$from,'date_to'=>$to,'role'=>$role,'status'=>$status],'users'=>$summary,'daily'=>$daily->fetchAll(),'logins'=>$login->fetch(),'tickets'=>$tickets->fetch()]);
}
if($action==='security'&&$method==='GET'){
    $logins=$pdo->query("SELECT l.user_id,u.name,u.email,l.succeeded,l.ip_hash,l.user_agent,l.created_at FROM login_history l LEFT JOIN users u ON u.id=l.user_id ORDER BY l.id DESC LIMIT 250")->fetchAll();
    $sessions=$pdo->query("SELECT s.session_hash,s.user_id,u.name,u.email,s.user_agent,s.ip_hash,s.started_at,s.last_seen_at FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.revoked_at IS NULL AND s.last_seen_at>=UTC_TIMESTAMP()-INTERVAL 30 MINUTE ORDER BY s.last_seen_at DESC LIMIT 250")->fetchAll();
    $auditWhere=[];$auditParams=[];$adminFilter=max(0,(int)($_GET['admin_id']??0));$userFilter=max(0,(int)($_GET['user_id']??0));$actionFilter=trim((string)($_GET['action_filter']??''));$from=(string)($_GET['date_from']??'');$to=(string)($_GET['date_to']??'');
    if($adminFilter>0){$auditWhere[]='admin_id=?';$auditParams[]=$adminFilter;}if($userFilter>0){$auditWhere[]='target_user_id=?';$auditParams[]=$userFilter;}if($actionFilter!==''){$auditWhere[]='action LIKE ?';$auditParams[]='%'.substr($actionFilter,0,80).'%';}
    if($from!==''&&preg_match('/^\d{4}-\d{2}-\d{2}$/',$from)){$auditWhere[]='created_at>=?';$auditParams[]=$from.' 00:00:00';}if($to!==''&&preg_match('/^\d{4}-\d{2}-\d{2}$/',$to)){$auditWhere[]='created_at<DATE_ADD(?,INTERVAL 1 DAY)';$auditParams[]=$to;}
    $auditQuery=$pdo->prepare('SELECT id,admin_id,actor_name,action,target_user_id,details,previous_value,new_value,reason,success,ip_hash,created_at FROM admin_audit'.($auditWhere?' WHERE '.implode(' AND ',$auditWhere):'').' ORDER BY id DESC LIMIT 300');$auditQuery->execute($auditParams);$audits=$auditQuery->fetchAll();
    $alerts=$pdo->query("SELECT email_hash,COUNT(*) failures,MAX(created_at) last_attempt FROM login_history WHERE succeeded=0 AND created_at>=UTC_TIMESTAMP()-INTERVAL 24 HOUR GROUP BY email_hash HAVING COUNT(*)>=5 ORDER BY failures DESC LIMIT 100")->fetchAll();
    $lockouts=$pdo->query("SELECT email_hash,failures,blocked_until FROM login_attempts WHERE blocked_until>UTC_TIMESTAMP() ORDER BY blocked_until DESC LIMIT 100")->fetchAll();
    reply(['logins'=>$logins,'sessions'=>$sessions,'audits'=>$audits,'alerts'=>$alerts,'lockouts'=>$lockouts,'two_factor'=>'Not available: no 2FA provider is connected. IP addresses are stored as hashes for privacy.']);
}
if($action==='revoke_session'&&$method==='POST'){
    feature_step_up();$sessionHash=(string)($body['session_hash']??'');$reason=feature_text((string)($body['reason']??''),8,500,'Add a reason of 8–500 characters.');if(!preg_match('/^[a-f0-9]{64}$/',$sessionHash))reply(['error'=>'Invalid session reference.'],422);
    $q=$pdo->prepare('SELECT s.user_id,u.is_super_admin FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.session_hash=? AND s.revoked_at IS NULL');$q->execute([$sessionHash]);$session=$q->fetch();if(!$session)reply(['error'=>'This session is already revoked or unavailable.'],404);$uid=(int)$session['user_id'];if((int)$session['is_super_admin']===1&&!user_is_super_admin($actorId))reply(['error'=>'Only a Super Admin may revoke a Super Admin session.'],403);$pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE session_hash=?')->execute([$sessionHash]);$pdo->prepare('UPDATE users SET session_version=session_version+1 WHERE id=?')->execute([$uid]);$pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL')->execute([$uid]);feature_audit($actorId,'security_session_revoked',$uid,$reason);reply(['ok'=>true]);
}
if($action==='user_health'&&$method==='GET'){
    $rows=$pdo->query("SELECT u.id,u.name,u.username,u.email,u.account_status,u.email_verified_at,u.last_active_at,u.created_at,u.force_password_reset,(u.name='' OR u.username IS NULL OR u.username='') profile_incomplete,(SELECT COUNT(*) FROM recovery_requests r WHERE r.user_id=u.id AND r.status='pending') recovery_pending,(SELECT COUNT(*) FROM support_tickets t WHERE t.user_id=u.id AND t.status IN ('open','pending','in_progress','escalated')) support_pending,(SELECT COUNT(*) FROM login_history l WHERE l.user_id=u.id AND l.succeeded=0 AND l.created_at>=UTC_TIMESTAMP()-INTERVAL 24 HOUR) failed_recent FROM users u WHERE u.email_verified_at IS NULL OR u.name='' OR u.username IS NULL OR u.username='' OR u.last_active_at IS NULL OR u.last_active_at<UTC_TIMESTAMP()-INTERVAL 30 DAY OR u.force_password_reset=1 OR EXISTS(SELECT 1 FROM recovery_requests r WHERE r.user_id=u.id AND r.status='pending') OR EXISTS(SELECT 1 FROM support_tickets t WHERE t.user_id=u.id AND t.status IN ('open','pending','in_progress','escalated')) OR EXISTS(SELECT 1 FROM login_history l WHERE l.user_id=u.id AND l.succeeded=0 AND l.created_at>=UTC_TIMESTAMP()-INTERVAL 24 HOUR GROUP BY l.user_id HAVING COUNT(*)>=5) ORDER BY u.id DESC LIMIT 300")->fetchAll();reply(['users'=>$rows]);
}
if($action==='moderation_history'&&$method==='GET'){$targetId=max(0,(int)($_GET['user_id']??0));feature_target($targetId);$q=$pdo->prepare('SELECT w.id,w.warning_message,w.reason,w.created_at,u.name AS admin_name FROM user_warnings w JOIN users u ON u.id=w.admin_id WHERE w.user_id=? ORDER BY w.id DESC LIMIT 100');$q->execute([$targetId]);reply(['warnings'=>$q->fetchAll()]);}
if($action==='moderation_warning'&&$method==='POST'){
    $targetId=max(0,(int)($body['user_id']??0));$user=feature_target($targetId);$reason=feature_text((string)($body['reason']??''),8,500,'Provide a reason of 8–500 characters.');$message=feature_text((string)($body['message']??''),5,1000,'Warning message must be 5–1,000 characters.');if($targetId===$actorId||$user['is_admin']||$user['is_super_admin'])reply(['error'=>'Only ordinary user accounts can receive moderator warnings.'],403);
    $pdo->beginTransaction();try{$pdo->prepare('INSERT INTO user_warnings (user_id,admin_id,warning_message,reason) VALUES (?,?,?,?)')->execute([$targetId,$actorId,$message,$reason]);$pdo->prepare("INSERT INTO platform_notifications (title,message,notification_type,audience_description,status,created_by_admin_id,recipient_count) VALUES ('Account warning',?,'suspension_warning',?,'sent',?,1)")->execute([$message,'User #'.$targetId,$actorId]);$notice=(int)$pdo->lastInsertId();$pdo->prepare("INSERT INTO user_notifications (notification_id,user_id,delivery_status,delivered_at) VALUES (?,?,'delivered',UTC_TIMESTAMP())")->execute([$notice,$targetId]);$pdo->commit();feature_audit($actorId,'moderator_warning_issued',$targetId,$reason,null,$message);reply(['ok'=>true]);}catch(Throwable $error){if($pdo->inTransaction())$pdo->rollBack();throw $error;}
}
if($action==='moderation_restrict'&&$method==='POST'){
    feature_step_up();$targetId=max(0,(int)($body['user_id']??0));$user=feature_target($targetId);$reason=feature_text((string)($body['reason']??''),8,500,'Provide a reason of 8–500 characters.');if($targetId===$actorId||$user['is_admin']||$user['is_super_admin']||user_has_permission($targetId,'dashboard.view'))reply(['error'=>'Moderators can restrict ordinary user accounts only.'],403);
    $roleId=feature_role_id('restricted_user');$oldRoles=$pdo->prepare('SELECT r.role_key FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=?');$oldRoles->execute([$targetId]);$previous=$oldRoles->fetchAll(PDO::FETCH_COLUMN,0);$pdo->beginTransaction();try{$pdo->prepare('DELETE FROM user_roles WHERE user_id=?')->execute([$targetId]);$pdo->prepare('INSERT INTO user_roles (user_id,role_id,assigned_by_user_id) VALUES (?,?,?)')->execute([$targetId,$roleId,$actorId]);$pdo->prepare("UPDATE users SET role='restricted_user',is_admin=0,echo_plus=0,session_version=session_version+1 WHERE id=?")->execute([$targetId]);$pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL')->execute([$targetId]);$old=json_encode($previous);$new='["restricted_user"]';$pdo->prepare("INSERT INTO permission_history (actor_user_id,target_user_id,role_id,action,reason,previous_value,new_value,ip_hash) VALUES (?,?,?,'user_restricted',?,?,?,?)")->execute([$actorId,$targetId,$roleId,$reason,$old,$new,hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'unknown'))]);feature_audit($actorId,'user_restricted',$targetId,$reason,$old,$new);$pdo->commit();reply(['ok'=>true]);}catch(Throwable $error){if($pdo->inTransaction())$pdo->rollBack();throw $error;}
}
if($action==='bulk_users'&&$method==='POST'){
    $reason=feature_text((string)($body['reason']??''),8,500,'Add a reason of 8–500 characters.');$ids=array_values(array_unique(array_filter(array_map('intval',(array)($body['user_ids']??[])),static fn(int $id):bool=>$id>0)));$op=(string)($body['operation']??'');if(!$ids||count($ids)>100)reply(['error'=>'Select between 1 and 100 accounts.'],422);if(!in_array($op,['suspend','deactivate','reactivate','force_logout'],true))reply(['error'=>'Choose a supported bulk action.'],422);
    feature_step_up();$changed=[];$q=$pdo->prepare('SELECT id,is_super_admin FROM users WHERE id=?');foreach($ids as $id){if($id===$actorId)continue;$q->execute([$id]);$user=$q->fetch();if(!$user||((int)$user['is_super_admin']===1&&!user_is_super_admin($actorId)))continue;$changed[]=$id;}
    if(!$changed)reply(['error'=>'No selected accounts are eligible for this action.'],422);$statusMap=['suspend'=>'suspended','deactivate'=>'deactivated','reactivate'=>'active'];foreach($changed as $id){if($op==='force_logout'){$pdo->prepare('UPDATE users SET session_version=session_version+1 WHERE id=?')->execute([$id]);$pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL')->execute([$id]);}else{$statusValue=$statusMap[$op];$pdo->prepare('UPDATE users SET account_status=?,session_version=session_version+1 WHERE id=?')->execute([$statusValue,$id]);if($statusValue!=='active')$pdo->prepare('UPDATE user_sessions SET revoked_at=UTC_TIMESTAMP() WHERE user_id=? AND revoked_at IS NULL')->execute([$id]);}feature_audit($actorId,'bulk_'.$op,$id,$reason);}
    reply(['ok'=>true,'changed'=>count($changed),'skipped'=>count($ids)-count($changed)]);
}

if($action==='impersonate_start'&&$method==='POST'){
    feature_step_up();$targetId=max(0,(int)($body['user_id']??0));$reason=feature_text((string)($body['reason']??''),8,500,'Provide the troubleshooting reason.');$target=feature_target($targetId);if($targetId===$actorId||$target['is_admin']||$target['is_super_admin']||user_has_permission($targetId,'dashboard.view'))reply(['error'=>'Read-only view is available for ordinary user accounts only.'],403);if($target['account_status']!=='active')reply(['error'=>'Only active accounts can be viewed.'],409);
    if(!empty($_SESSION['impersonation']))reply(['error'=>'End the current view-as-user session first.'],409);
    $pdo->prepare('INSERT INTO admin_impersonations (admin_id,target_user_id,reason,ip_hash) VALUES (?,?,?,?)')->execute([$actorId,$targetId,$reason,hash('sha256',(string)($_SERVER['REMOTE_ADDR']??'unknown'))]);$sessionId=(int)$pdo->lastInsertId();$_SESSION['impersonation']=['id'=>$sessionId,'target_id'=>$targetId];feature_audit($actorId,'impersonation_started',$targetId,$reason);reply(['ok'=>true,'impersonation_id'=>$sessionId]);
}
if($action==='impersonate_view'&&$method==='GET'){
    $imp=$_SESSION['impersonation']??null;if(!$imp)reply(['error'=>'No active view-as-user session.'],409);$target=feature_target((int)$imp['target_id']);$q=$pdo->prepare('SELECT state_json,updated_at FROM user_data WHERE user_id=?');$q->execute([(int)$imp['target_id']]);$data=$q->fetch();$raw=$data?json_decode((string)$data['state_json'],true):null;$state=null;if(is_array($raw)){$state=['name'=>(string)($raw['name']??$target['name']),'book_count'=>is_array($raw['books']??null)?count($raw['books']):0,'books'=>array_map(static fn(array $book):array=>array_intersect_key($book,array_flip(['id','title','author','genre','progress','chapters'])),array_filter((array)($raw['books']??[]),'is_array')),'plan_count'=>is_array($raw['plans']??null)?count($raw['plans']):0,'minutes'=>(int)($raw['minutes']??0)];}reply(['user'=>['id'=>(int)$target['id'],'name'=>$target['name'],'email'=>$target['email'],'role'=>$target['role']],'state'=>$state,'read_only'=>true,'started_at'=>$_SESSION['impersonation_started_at']??null]);
}
if($action==='impersonate_end'&&$method==='POST'){
    $imp=$_SESSION['impersonation']??null;if(!$imp)reply(['error'=>'No active view-as-user session.'],409);$pdo->prepare('UPDATE admin_impersonations SET ended_at=UTC_TIMESTAMP() WHERE id=? AND admin_id=? AND ended_at IS NULL')->execute([(int)$imp['id'],$actorId]);feature_audit($actorId,'impersonation_ended',(int)$imp['target_id'],'Read-only troubleshooting ended');unset($_SESSION['impersonation'],$_SESSION['impersonation_started_at']);reply(['ok'=>true]);
}

if($action==='ai_usage'&&$method==='GET'){
    $spend=(float)$pdo->query("SELECT COALESCE(SUM(cost_usd),0) FROM ai_usage WHERE created_at>=DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-01')")->fetchColumn();
    $month=$pdo->query("SELECT service,COUNT(*) requests,COALESCE(SUM(characters),0) characters,COALESCE(SUM(input_tokens),0) input_tokens,COALESCE(SUM(output_tokens),0) output_tokens,COALESCE(SUM(cost_usd),0) cost,COALESCE(SUM(status='error'),0) errors,COALESCE(AVG(duration_ms),0) avg_ms FROM ai_usage WHERE created_at>=DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-01') GROUP BY service")->fetchAll();
    $daily=$pdo->query("SELECT DATE(created_at) day,service,COUNT(*) requests,COALESCE(SUM(characters),0) characters,COALESCE(SUM(input_tokens+output_tokens),0) tokens,COALESCE(SUM(cost_usd),0) cost FROM ai_usage WHERE created_at>=UTC_TIMESTAMP()-INTERVAL 30 DAY GROUP BY DATE(created_at),service ORDER BY day DESC LIMIT 120")->fetchAll();
    $users=$pdo->query("SELECT u.id,u.name,u.email,m.requests,m.characters,m.tokens,m.cost,m.last_used,COALESCE(t.characters,0) all_characters,COALESCE(t.tokens,0) all_tokens FROM (SELECT user_id,COUNT(*) requests,COALESCE(SUM(characters),0) characters,COALESCE(SUM(input_tokens+output_tokens),0) tokens,COALESCE(SUM(cost_usd),0) cost,MAX(created_at) last_used FROM ai_usage WHERE created_at>=DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-01') GROUP BY user_id) m JOIN users u ON u.id=m.user_id LEFT JOIN (SELECT user_id,COALESCE(SUM(characters),0) characters,COALESCE(SUM(input_tokens+output_tokens),0) tokens FROM ai_usage GROUP BY user_id) t ON t.user_id=u.id ORDER BY m.cost DESC,m.characters DESC LIMIT 100")->fetchAll();
    $settings=$pdo->query('SELECT setting_key,setting_value FROM ai_settings')->fetchAll(PDO::FETCH_KEY_PAIR);
    $cache=$pdo->query('SELECT COUNT(*) files,COALESCE(SUM(characters),0) characters,COALESCE(SUM(hits),0) hits,COALESCE(SUM(bytes),0) bytes FROM ai_audio_cache')->fetch();
    $channel=$pdo->query("SELECT COALESCE(SUM(status='error'),0) errors,COALESCE(SUM(status='blocked'),0) blocked,COUNT(*) requests FROM ai_usage WHERE created_at>=DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-01')")->fetch();
    $tariff=['tts_rate_per_million'=>(float)($settings['tts_rate_per_million']??30),'chat_input_rate_per_million'=>(float)($settings['chat_input_rate_per_million']??0.3),'chat_output_rate_per_million'=>(float)($settings['chat_output_rate_per_million']??2.5),'google_key'=>is_file(dirname(__DIR__).'/.private/google-tts.json'),'openrouter_key'=>trim((string)($config['ai']['openrouter_key']??''))!==''];
    reply(['spend'=>$spend,'budget'=>(float)($settings['monthly_budget_usd']??5),'month'=>$month,'daily'=>$daily,'users'=>$users,'settings'=>$settings,'cache'=>$cache,'channel'=>$channel,'tariff'=>$tariff]);
}
if($action==='ai_usage_export'&&$method==='GET'){
    $rows=$pdo->query("SELECT u.id,u.name,u.email,m.requests,m.characters,m.input_tokens,m.output_tokens,m.cost,m.last_used,COALESCE(t.characters,0) all_characters,COALESCE(t.tokens,0) all_tokens FROM (SELECT user_id,COUNT(*) requests,COALESCE(SUM(characters),0) characters,COALESCE(SUM(input_tokens),0) input_tokens,COALESCE(SUM(output_tokens),0) output_tokens,COALESCE(SUM(cost_usd),0) cost,MAX(created_at) last_used FROM ai_usage WHERE created_at>=DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-01') GROUP BY user_id) m JOIN users u ON u.id=m.user_id LEFT JOIN (SELECT user_id,COALESCE(SUM(characters),0) characters,COALESCE(SUM(input_tokens+output_tokens),0) tokens FROM ai_usage GROUP BY user_id) t ON t.user_id=u.id ORDER BY m.cost DESC,m.characters DESC")->fetchAll();
    header_remove('Content-Type');header('Content-Type: text/csv; charset=utf-8');header('Content-Disposition: attachment; filename=echo-reader-ai-usage.csv');$out=fopen('php://output','w');fputcsv($out,['User ID','Name','Email','Requests this month','Characters this month','Input tokens this month','Output tokens this month','Cost USD this month','Last used (UTC)','All-time characters','All-time tokens']);foreach($rows as $row)fputcsv($out,[(int)$row['id'],$row['name'],$row['email'],(int)$row['requests'],(int)$row['characters'],(int)$row['input_tokens'],(int)$row['output_tokens'],number_format((float)$row['cost'],6,'.',''),$row['last_used'],(int)$row['all_characters'],(int)$row['all_tokens']]);fclose($out);exit;
}
if($action==='ai_settings_save'&&$method==='POST'){
    feature_step_up();
    $rules=[
        'tts_enabled'=>['flag',null],'chat_enabled'=>['flag',null],
        'monthly_budget_usd'=>['number',0,1000],'tts_daily_chars'=>['int',0,1000000],'chat_daily_tokens'=>['int',0,10000000],
        'tts_rate_per_million'=>['number',0,1000],'chat_input_rate_per_million'=>['number',0,1000],'chat_output_rate_per_million'=>['number',0,1000],
    ];
    $clean=[];
    foreach($rules as $key=>$rule){
        if(!array_key_exists($key,$body))continue;$raw=$body[$key];
        if($rule[0]==='flag'){$value=filter_var($raw,FILTER_VALIDATE_BOOLEAN)?'1':'0';}
        elseif($rule[0]==='int'){$value=is_numeric($raw)?(string)max((int)$rule[1],min((int)$rule[2],(int)$raw)):null;}
        else{$value=is_numeric($raw)?(string)round(max((float)$rule[1],min((float)$rule[2],(float)$raw)),4):null;}
        if($value===null)reply(['error'=>'The value for '.$key.' is not valid.'],422);
        $clean[$key]=$value;
    }
    if(isset($body['tts_voice'])){$voice=preg_replace('/[^A-Za-z0-9_-]/','',(string)$body['tts_voice']);if(!preg_match('/^en-[A-Za-z]{2}-Chirp3-HD-[A-Za-z]+$/',$voice))reply(['error'=>'Choose a Chirp 3 HD voice name such as en-US-Chirp3-HD-Charon.'],422);$clean['tts_voice']=$voice;}
    if(isset($body['chat_model'])){$model=trim((string)$body['chat_model']);if(!preg_match('#^[A-Za-z0-9_./:-]{3,120}$#',$model))reply(['error'=>'Use a valid model id such as google/gemini-3.5-flash-lite.'],422);$clean['chat_model']=$model;}
    if(!$clean)reply(['error'=>'No settings were changed.'],422);
    $before=$pdo->query('SELECT setting_key,setting_value FROM ai_settings')->fetchAll(PDO::FETCH_KEY_PAIR);
    $upsert=$pdo->prepare('INSERT INTO ai_settings (setting_key,setting_value) VALUES (?,?) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)');
    foreach($clean as $key=>$value)$upsert->execute([$key,$value]);
    $changed=[];foreach($clean as $key=>$value){if((string)($before[$key]??'')!==$value)$changed[]=$key.'='.$value;}
    feature_audit($actorId,'ai_settings_saved',null,substr(implode('; ',$changed),0,255),$before?json_encode($before):null,json_encode($clean));
    reply(['ok'=>true,'changed'=>$changed,'settings'=>$clean]);
}
if($action==='ai_voice_test'&&$method==='POST'){
    feature_step_up();$voice=preg_replace('/[^A-Za-z0-9_-]/','',(string)($body['voice']??''));if(!preg_match('/^en-[A-Za-z]{2}-Chirp3-HD-[A-Za-z]+$/',$voice))reply(['error'=>'Choose a valid Chirp 3 HD voice.'],422);
    $keyPath=dirname(__DIR__).'/.private/google-tts.json';if(!is_file($keyPath))reply(['error'=>'Google key file is not uploaded yet. Add public_html/.private/google-tts.json.'],409);
    feature_audit($actorId,'ai_voice_test',null,'voice='.$voice);reply(['ok'=>true,'voice'=>$voice,'message'=>'The key file is in place. Play one passage in the reader to hear the voice.']);
}

reply(['error'=>'Unknown administrative feature action.'],404);
