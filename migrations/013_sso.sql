-- 013 · Acceso con El Kuartel (SSO). Tipos de usuario: manual (por defecto) o sso.
-- Los usuarios SSO se enlazan por sso_sub (identificador estable de El Kuartel).
ALTER TABLE users ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE users ADD COLUMN IF NOT EXISTS sso_sub TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_sso_sub_key ON users (sso_sub) WHERE sso_sub IS NOT NULL;
