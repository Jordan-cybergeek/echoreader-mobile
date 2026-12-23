<?php
// Safe example only. Copy to ../.private/config.php and edit that untracked file.
// Never upload this example as an account endpoint or put secrets in web-app/.
return [
    // Optional Unsplash Access Key. Set only in private server configuration.
    'unsplash_access_key' => '',
    'host' => '127.0.0.1',
    'name' => 'echoreader',
    'user' => 'echoreader',
    'password' => 'REPLACE_WITH_DATABASE_PASSWORD',
    'admin_email' => '',
    'mail_from' => 'no-reply@example.com',
    'base_url' => 'http://127.0.0.1:5180',
    'google_client_id' => 'REPLACE_WITH_WEB_CLIENT_ID.apps.googleusercontent.com',
    'google_client_secret' => 'REPLACE_WITH_WEB_CLIENT_SECRET',
    'google_redirect_uri' => 'http://127.0.0.1:5180/api/google_auth.php',
    'google_app_url' => 'http://127.0.0.1:5180/',
];
