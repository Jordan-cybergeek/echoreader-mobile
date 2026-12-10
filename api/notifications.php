<?php
declare(strict_types=1);
require __DIR__ . '/bootstrap.php';
$userId=require_user_id();
if(!user_has_permission($userId,'platform.notifications'))reply(['error'=>'Your current access level does not allow notifications.'],403);
$action=(string)($_GET['action']??'list');
if($_SERVER['REQUEST_METHOD']==='GET'&&$action==='list'){
    $q=$pdo->prepare("SELECT un.id,un.notification_id,un.delivery_status,un.delivered_at,un.read_at,n.title,n.message,n.notification_type FROM user_notifications un JOIN platform_notifications n ON n.id=un.notification_id WHERE un.user_id=? ORDER BY un.id DESC LIMIT 100");$q->execute([$userId]);reply(['notifications'=>$q->fetchAll()]);
}
if($_SERVER['REQUEST_METHOD']==='POST'){
    require_same_origin();$body=request_body();
    if($action==='read'){
        $id=max(0,(int)($body['id']??0));if($id===0)$pdo->prepare('UPDATE user_notifications SET read_at=UTC_TIMESTAMP() WHERE user_id=? AND read_at IS NULL')->execute([$userId]);else $pdo->prepare('UPDATE user_notifications SET read_at=UTC_TIMESTAMP() WHERE id=? AND user_id=?')->execute([$id,$userId]);reply(['ok'=>true]);
    }
}
reply(['error'=>'Unknown notification action.'],404);
