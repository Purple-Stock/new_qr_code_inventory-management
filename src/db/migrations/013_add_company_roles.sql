CREATE TABLE company_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  qr_only INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  updated_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now'))
);
CREATE UNIQUE INDEX index_company_roles_on_company_id_and_name
  ON company_roles (company_id, name);
CREATE INDEX index_company_roles_on_company_id ON company_roles (company_id);

-- WHY: SQLite cannot ALTER a CHECK. Rebuild so role may be custom and
-- custom_role_id can reference company_roles. No ON DELETE CASCADE: a
-- role still assigned later returns 409 COMPANY_ROLE_IN_USE.
CREATE TABLE team_members_new (
  team_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'viewer' CHECK(role IN ('admin', 'operator', 'viewer', 'custom')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'invited', 'suspended')),
  custom_role_id INTEGER,
  permission_overrides_json TEXT,
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  updated_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  PRIMARY KEY (team_id, user_id),
  FOREIGN KEY (team_id) REFERENCES teams(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (custom_role_id) REFERENCES company_roles(id)
);

INSERT INTO team_members_new (team_id, user_id, role, status, created_at, updated_at)
SELECT team_id, user_id, role, status, created_at, updated_at FROM team_members;

DROP TABLE team_members;
ALTER TABLE team_members_new RENAME TO team_members;
CREATE INDEX index_team_members_on_team_id ON team_members (team_id);
CREATE INDEX index_team_members_on_user_id ON team_members (user_id);
