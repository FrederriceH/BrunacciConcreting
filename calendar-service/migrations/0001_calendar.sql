CREATE TABLE IF NOT EXISTS calendar (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 0, document TEXT NOT NULL);
INSERT OR IGNORE INTO calendar (id,document) VALUES (1,'{"events":{},"people":{},"jobs":{},"invitations":{},"feeds":{},"mail":{}}');
