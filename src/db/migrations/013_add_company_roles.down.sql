-- WHY: restore the pre-013 team_members CHECK (no custom) before dropping
-- company_roles, which team_members.custom_role_id references.
CREATE TABLE team_members_old (
  team_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'viewer' CHECK(role IN ('admin', 'operator', 'viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'invited', 'suspended')),
  created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  updated_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now')),
  PRIMARY KEY (team_id, user_id),
  FOREIGN KEY (team_id) REFERENCES teams(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

INSERT INTO team_members_old (team_id, user_id, role, status, created_at, updated_at)
SELECT team_id, user_id, role, status, created_at, updated_at FROM team_members;

DROP TABLE team_members;
ALTER TABLE team_members_old RENAME TO team_members;
CREATE INDEX index_team_members_on_team_id ON team_members (team_id);
CREATE INDEX index_team_members_on_user_id ON team_members (user_id);

DROP INDEX IF EXISTS index_company_roles_on_company_id_and_name;
DROP INDEX IF EXISTS index_company_roles_on_company_id;
DROP TABLE IF EXISTS company_roles;
