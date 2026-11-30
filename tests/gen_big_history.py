#!/usr/bin/env python3
"""Writes a large synthetic Chrome History DB for parse-time testing: python3 tests/gen_big_history.py out.db [target_mb]"""
import sys, sqlite3, random, os, time
out = sys.argv[1]; target = float(sys.argv[2]) if len(sys.argv) > 2 else 50
if os.path.exists(out): os.remove(out)
random.seed(1)
db = sqlite3.connect(out)
db.executescript("CREATE TABLE urls(id INTEGER PRIMARY KEY AUTOINCREMENT, url LONGVARCHAR, title LONGVARCHAR, visit_count INTEGER DEFAULT 0 NOT NULL, typed_count INTEGER DEFAULT 0 NOT NULL, last_visit_time INTEGER NOT NULL, hidden INTEGER DEFAULT 0 NOT NULL);"
                 "CREATE TABLE visits(id INTEGER PRIMARY KEY, url INTEGER NOT NULL, visit_time INTEGER NOT NULL, from_visit INTEGER, transition INTEGER DEFAULT 0 NOT NULL, segment_id INTEGER, visit_duration INTEGER DEFAULT 0 NOT NULL);")
hosts = [f'site{i}.com' for i in range(3000)] + ['www.github.com', 'youtube.com', 'google.com', 'reddit.com', 'en.wikipedia.org']
now = time.time(); WK = 11644473600
n = 0; uid = 0
while os.path.getsize(out) / 1e6 < target:
    rows_u, rows_v = [], []
    for _ in range(20000):
        uid += 1
        h = random.choice(hosts) if random.random() < 0.6 else random.choice(hosts[-5:])
        url = f'https://{h}/path/{random.randint(0, 10**9)}/page?query={"x" * random.randint(20, 120)}'
        t = int((now - random.random() * 360 * 86400 + WK) * 1e6)
        rows_u.append((uid, url, 'Some page title ' + str(uid), 1, t))
        for k in range(2):
            rows_v.append((uid * 2 + k, uid, t + k * 40_000_000, random.choice([0, 0, 30_000_000, 120_000_000])))
    db.executemany('INSERT INTO urls(id,url,title,visit_count,last_visit_time) VALUES(?,?,?,?,?)', rows_u)
    db.executemany('INSERT INTO visits(id,url,visit_time,visit_duration) VALUES(?,?,?,?)', rows_v)
    db.commit()
db.close(); print(out, os.path.getsize(out) / 1e6, 'MB', uid * 2, 'visits')
