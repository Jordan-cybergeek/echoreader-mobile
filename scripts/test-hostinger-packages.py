"""Run after npm run package:hostinger-root and npm run package:backend."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
out = root / '.tmp' / 'hostinger-v2'
api = {f.name: f.read_bytes() for f in (root / 'api').glob('*.php') if f.name != 'config.example.php'}
required = {'admin_memberships.php', 'billing_providers.php', 'billing.php', 'contact.php',
            'cron.php', 'mailer.php', 'subscriptions_core.php', 'subscriptions.php'}
assert required <= api.keys()
rules = (out / 'MERGE-media-types.txt').read_text()
assert 'AddType audio/wav .wav' in rules and 'AddType audio/mpeg .mp3' in rules
assert '<Files "manifest.json">\n  ForceType application/manifest+json\n</Files>' in rules
assert rules.strip() in (root / '.htaccess').read_text()
for name, prefix in [
    ('hostinger-root-upload', 'EchoReader-Hostinger-Root-Update/public_html/'),
    ('public-html-direct', ''),
    ('backend-upload', 'EchoReader/public_html/'),
]:
    archive = out / ('echoreader-' + name + '.zip')
    assert sha256(archive.read_bytes()).hexdigest() == Path(str(archive) + '.sha256').read_text().split()[0]
    with ZipFile(archive) as z:
        assert z.testzip() is None
        paths = z.namelist()
        assert len(set(paths)) == len(paths)
        assert all('..' not in p.split('/') and not p.startswith('/') for p in paths)
        assert {p.removeprefix(prefix + 'api/') for p in paths if p.startswith(prefix + 'api/') and p.endswith('.php')} == api.keys()
        for file, data in api.items():
            assert z.read(prefix + 'api/' + file) == data, file
        if name != 'backend-upload':
            assert prefix + '.htaccess' not in paths
            assert not any(p.startswith(prefix + '.private/') for p in paths)
            protect = z.read(prefix + 'api/.htaccess').decode()
            assert 'Require all denied' in protect
            for helper in ['mailer', 'billing_providers', 'subscriptions_core']:
                assert helper in protect
            assert prefix + 'manifest.json' in paths
            for ext in ['.mp3', '.wav']:
                assert any(p.startswith(prefix + 'voice-samples/') and p.endswith(ext) for p in paths)
            if prefix:
                assert z.read('EchoReader-Hostinger-Root-Update/MERGE-media-types.txt').decode().splitlines() == rules.splitlines()
        else:
            assert rules.strip() in z.read(prefix + '.htaccess').decode().replace('\r\n', '\n')
        print(archive.name, len(api), 'unchanged API files, archive and configuration checks passed')
