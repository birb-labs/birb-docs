ALTER TABLE projects DROP COLUMN banner;
ALTER TABLE projects ADD COLUMN kind TEXT NOT NULL DEFAULT 'project';
ALTER TABLE project_groups ADD COLUMN kind TEXT NOT NULL DEFAULT 'project';
ALTER TABLE categories ADD COLUMN kind TEXT NOT NULL DEFAULT 'project';
ALTER TABLE templates ADD COLUMN kind TEXT NOT NULL DEFAULT 'project';
CREATE INDEX idx_projects_kind ON projects(kind);
