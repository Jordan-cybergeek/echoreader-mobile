# Ask Echo access

Ask Echo is included with **EchoReader Pro Plus**. It stays hidden on sign-in, signup, password reset and other account-access screens. The server checks the Pro Plus entitlement again before any assistant request reaches the AI provider.

## Enabling an account

1. Deploy the updated API files. The existing bootstrap migration creates the **EchoReader Pro Plus** role and its `platform.pro_plus` permission on the next API request.
2. In the administrator dashboard, open **Roles & permissions** and assign **EchoReader Pro Plus** to the intended reader. The existing workflow requires an administrator password check and an assignment reason.
3. The reader signs in again after the role change. Role assignment ends existing sessions, so the next authenticated session receives the current access flag.

Existing Free and Plus accounts are not automatically upgraded. Regular administrator accounts also do not receive assistant access automatically. Super Admin accounts receive the entitlement for administration and testing. Assigning the Standard or Restricted role removes assistant access.

## Access checks

- `auth.php?action=me` and successful email login expose `user.echo_pro_plus`, calculated from server permissions. Editing library data or a browser flag cannot grant server access.
- `ai.php?action=status` returns `chat_enabled: false` and `chat_tokens_left: 0` without the entitlement.
- `ai.php?action=chat` returns HTTP 403 with `code: pro_plus_required` before reading the question or contacting the AI provider when the entitlement is absent.
- Narration/TTS remains governed by its existing settings and limits.

This change does not connect a payment provider, collect a payment, or activate automatic billing. Until billing is integrated, verified upgrades are assigned manually through the role workflow. Test Free, Plus, Pro Plus, downgraded, and logged-out sessions on the hosted PHP/MySQL app before publishing the release.
