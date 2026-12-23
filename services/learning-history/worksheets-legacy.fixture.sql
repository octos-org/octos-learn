-- Worksheet tables as the first version of the service (pack prototype-three 0.1.0) wrote them: one sheet handed in and
-- partly read, one still open. Read by worksheets.test.mjs; do not bring it up to date.
CREATE TABLE worksheets(
  owner TEXT NOT NULL, worksheet_id TEXT NOT NULL, session_id TEXT NOT NULL,
  pack_id TEXT NOT NULL, pack_version TEXT NOT NULL,
  public_json TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(owner,worksheet_id), UNIQUE(owner,session_id)
  );
INSERT INTO worksheets(owner,worksheet_id,session_id,pack_id,pack_version,public_json,created_at) VALUES('alice','566f8383-566c-4d68-a030-1e4e431731ae','learn-legacy','prototype-three','0.1.0','{"format":"octos.worksheet","version":1,"worksheet_id":"566f8383-566c-4d68-a030-1e4e431731ae","session_id":"learn-legacy","pack_id":"prototype-three","pack_version":"0.1.0","language":"zh-CN","title":"小练习","created_at":"2026-12-20T08:00:00.000Z","frame":{"x":0,"y":0,"width":1000,"height":1380},"header":{"x":32,"y":24,"width":936,"height":80},"footer":{"x":32,"y":1282,"width":936,"height":74},"items":[{"item_id":"q1","label":"1","kind":"choice","prompt":"把 24 张贴纸平均分给 4 个同学，每人几张？","item_bbox":{"x":32,"y":120,"width":936,"height":230},"choices":[{"choice_id":"a","text":"5"},{"choice_id":"b","text":"6"},{"choice_id":"c","text":"8"},{"choice_id":"d","text":"20"}]},{"item_id":"q2","label":"2","kind":"fill_blank","prompt":"36 + □ = 50，□ 里应该填几？","item_bbox":{"x":32,"y":374,"width":936,"height":400},"answer_format":"number","answer_bbox":{"x":56,"y":474,"width":300,"height":200},"scratch_bbox":{"x":388,"y":474,"width":556,"height":276}},{"item_id":"q3","label":"3","kind":"calculation","prompt":"列竖式计算：63 − 28","item_bbox":{"x":32,"y":798,"width":936,"height":460},"answer_format":"number","answer_bbox":{"x":56,"y":898,"width":300,"height":200},"scratch_bbox":{"x":388,"y":898,"width":556,"height":336}}]}','2026-12-20T08:00:00.000Z');
INSERT INTO worksheets(owner,worksheet_id,session_id,pack_id,pack_version,public_json,created_at) VALUES('alice','1bde1aa0-2ee0-42a2-85dc-471a4223f312','learn-legacy-open','prototype-three','0.1.0','{"format":"octos.worksheet","version":1,"worksheet_id":"1bde1aa0-2ee0-42a2-85dc-471a4223f312","session_id":"learn-legacy-open","pack_id":"prototype-three","pack_version":"0.1.0","language":"zh-CN","title":"小练习","created_at":"2026-12-20T08:00:00.000Z","frame":{"x":0,"y":0,"width":1000,"height":1380},"header":{"x":32,"y":24,"width":936,"height":80},"footer":{"x":32,"y":1282,"width":936,"height":74},"items":[{"item_id":"q1","label":"1","kind":"choice","prompt":"把 24 张贴纸平均分给 4 个同学，每人几张？","item_bbox":{"x":32,"y":120,"width":936,"height":230},"choices":[{"choice_id":"a","text":"5"},{"choice_id":"b","text":"6"},{"choice_id":"c","text":"8"},{"choice_id":"d","text":"20"}]},{"item_id":"q2","label":"2","kind":"fill_blank","prompt":"36 + □ = 50，□ 里应该填几？","item_bbox":{"x":32,"y":374,"width":936,"height":400},"answer_format":"number","answer_bbox":{"x":56,"y":474,"width":300,"height":200},"scratch_bbox":{"x":388,"y":474,"width":556,"height":276}},{"item_id":"q3","label":"3","kind":"calculation","prompt":"列竖式计算：63 − 28","item_bbox":{"x":32,"y":798,"width":936,"height":460},"answer_format":"number","answer_bbox":{"x":56,"y":898,"width":300,"height":200},"scratch_bbox":{"x":388,"y":898,"width":556,"height":336}}]}','2026-12-20T08:00:00.000Z');
CREATE TABLE worksheet_answer_keys(
  owner TEXT NOT NULL, worksheet_id TEXT NOT NULL, item_id TEXT NOT NULL,
  key_json TEXT NOT NULL, PRIMARY KEY(owner,worksheet_id,item_id)
  );
INSERT INTO worksheet_answer_keys(owner,worksheet_id,item_id,key_json) VALUES('alice','566f8383-566c-4d68-a030-1e4e431731ae','q1','{"kind":"choice","choice_id":"b"}');
INSERT INTO worksheet_answer_keys(owner,worksheet_id,item_id,key_json) VALUES('alice','566f8383-566c-4d68-a030-1e4e431731ae','q2','{"kind":"numeric","completion":{"kind":"numeric_answer","answer":"14"}}');
INSERT INTO worksheet_answer_keys(owner,worksheet_id,item_id,key_json) VALUES('alice','566f8383-566c-4d68-a030-1e4e431731ae','q3','{"kind":"numeric","completion":{"kind":"numeric_answer","answer":"35"}}');
INSERT INTO worksheet_answer_keys(owner,worksheet_id,item_id,key_json) VALUES('alice','1bde1aa0-2ee0-42a2-85dc-471a4223f312','q1','{"kind":"choice","choice_id":"b"}');
INSERT INTO worksheet_answer_keys(owner,worksheet_id,item_id,key_json) VALUES('alice','1bde1aa0-2ee0-42a2-85dc-471a4223f312','q2','{"kind":"numeric","completion":{"kind":"numeric_answer","answer":"14"}}');
INSERT INTO worksheet_answer_keys(owner,worksheet_id,item_id,key_json) VALUES('alice','1bde1aa0-2ee0-42a2-85dc-471a4223f312','q3','{"kind":"numeric","completion":{"kind":"numeric_answer","answer":"35"}}');
CREATE TABLE worksheet_submissions(
  owner TEXT NOT NULL, worksheet_id TEXT NOT NULL, submission_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL, choices_json TEXT NOT NULL, ink_json TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  PRIMARY KEY(owner,worksheet_id), UNIQUE(owner,submission_id)
  );
INSERT INTO worksheet_submissions(owner,worksheet_id,submission_id,fingerprint,choices_json,ink_json,submitted_at) VALUES('alice','566f8383-566c-4d68-a030-1e4e431731ae','sub-1','7b99a97cfe28a53a43c003d324d128bb3613aaff7847a68b220d0e5d5a735e73','{"q1":"b"}','{"format":"octos.worksheet-ink","version":1,"strokes":[{"stroke_id":"s1","item_id":"q2","region":"answer","paths":[{"d":"M60 500L90 540","fill":"none","stroke":"#174f49","stroke_width":4}]},{"stroke_id":"s2","item_id":"q3","region":"answer","paths":[{"d":"M60 500L90 540","fill":"none","stroke":"#174f49","stroke_width":4}]}]}','2026-12-20T08:00:00.000Z');
CREATE TABLE worksheet_results(
  owner TEXT NOT NULL, worksheet_id TEXT NOT NULL, item_id TEXT NOT NULL,
  status TEXT NOT NULL, source TEXT, recognized_text TEXT, confidence TEXT,
  lesson_turn_id TEXT, updated_at TEXT NOT NULL,
  PRIMARY KEY(owner,worksheet_id,item_id)
  );
INSERT INTO worksheet_results(owner,worksheet_id,item_id,status,source,recognized_text,confidence,lesson_turn_id,updated_at) VALUES('alice','566f8383-566c-4d68-a030-1e4e431731ae','q1','correct','choice',NULL,NULL,NULL,'2026-12-20T08:00:00.000Z');
INSERT INTO worksheet_results(owner,worksheet_id,item_id,status,source,recognized_text,confidence,lesson_turn_id,updated_at) VALUES('alice','566f8383-566c-4d68-a030-1e4e431731ae','q2','pending',NULL,NULL,NULL,NULL,'2026-12-20T08:00:00.000Z');
INSERT INTO worksheet_results(owner,worksheet_id,item_id,status,source,recognized_text,confidence,lesson_turn_id,updated_at) VALUES('alice','566f8383-566c-4d68-a030-1e4e431731ae','q3','unclear','recognition','36','low',NULL,'2026-12-20T08:00:00.000Z');
