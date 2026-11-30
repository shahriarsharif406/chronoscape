#!/usr/bin/env python3
"""Generates the tiny, deterministic history fixtures used by the tests. Run: python3 fixtures/make_fixtures.py"""
import json, os, sqlite3, calendar, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
WEBKIT_OFFSET = 11644473600  # seconds between 1601-01-01 and 1970-01-01


def ts(y, m, d, hh=10, mm=0, ss=0):
    return calendar.timegm(datetime.datetime(y, m, d, hh, mm, ss).timetuple())


def fresh(name):
    p = os.path.join(HERE, name)
    if os.path.exists(p):
        os.remove(p)
    return p


expected = {}

# ---------------- Chrome / Edge "History" ----------------
chrome_rows = []  # (unix_seconds, url, title, duration_seconds)
t0 = ts(2026, 10, 5, 10)
def add(url, n, start, step=90, dur=None):
    for i in range(n):
        d = dur[i % len(dur)] if dur else 0
        chrome_rows.append((start + i * step, url % i if '%' in url else url, 'page', d))

add('https://www.github.com/user/repo%d', 12, t0, 90, [30, 0, 45])
add('https://m.youtube.com/watch?v=%d', 6, t0 + 4000, 120, [0, 200])
add('https://youtu.be/abc%d', 4, t0 + 5000, 100, [0])
add('https://www.google.co.uk/search?q=%d', 5, t0 + 7000, 60, [0])
add('https://www.google.com.bd/search?q=%d', 3, t0 + 7500, 60, [0])
add('https://news.bbc.co.uk/story/%d', 5, t0 + 9000, 200, [0])
add('https://en.wikipedia.org/wiki/Page_%d', 6, t0 + 11000, 150, [60])
add('https://stackoverflow.com/questions/%d', 4, t0 + 13000, 300, [0])
add('http://localhost:3000/dev/%d', 3, t0 + 15000, 30, [0])
add('http://192.168.1.5/admin%d', 2, t0 + 15500, 30, [0])
add('chrome-extension://abcdefghijklmnop/page%d.html', 2, t0 + 16000, 30, [0])
add('file:///home/user/doc%d.pdf', 1, t0 + 16500, 30, [0])
add('ftp://files.example.org/x%d', 1, t0 + 17000, 30, [0])
chrome_rows.sort()
kept_chrome = [r for r in chrome_rows if r[1].startswith('http') and 'localhost' not in r[1] and '192.168' not in r[1]]

p = fresh('chrome-history-tiny')
db = sqlite3.connect(p)
db.executescript("""
CREATE TABLE urls(id INTEGER PRIMARY KEY AUTOINCREMENT, url LONGVARCHAR, title LONGVARCHAR, visit_count INTEGER DEFAULT 0 NOT NULL, typed_count INTEGER DEFAULT 0 NOT NULL, last_visit_time INTEGER NOT NULL, hidden INTEGER DEFAULT 0 NOT NULL);
CREATE TABLE visits(id INTEGER PRIMARY KEY, url INTEGER NOT NULL, visit_time INTEGER NOT NULL, from_visit INTEGER, transition INTEGER DEFAULT 0 NOT NULL, segment_id INTEGER, visit_duration INTEGER DEFAULT 0 NOT NULL, incremented_omnibox_typed_score BOOLEAN DEFAULT FALSE NOT NULL);
""")
for i, (t, url, title, dur) in enumerate(chrome_rows, start=1):
    wk = (t + WEBKIT_OFFSET) * 1000000
    db.execute("INSERT INTO urls(id,url,title,visit_count,last_visit_time) VALUES(?,?,?,1,?)", (i, url, title, wk))
    db.execute("INSERT INTO visits(id,url,visit_time,visit_duration) VALUES(?,?,?,?)", (i, i, wk + 123456, int(dur * 1000000)))
# a zero visit_time row that must be ignored
db.execute("INSERT INTO urls(id,url,title,last_visit_time) VALUES(999,'https://ignored.example.com/','x',0)")
db.execute("INSERT INTO visits(id,url,visit_time,visit_duration) VALUES(999,999,0,0)")
db.commit(); db.close()
dom_counts = {}
for r in kept_chrome:
    pass
expected['chrome'] = {
    'file': 'chrome-history-tiny', 'kept': len(kept_chrome), 'first': kept_chrome[0][0], 'last': kept_chrome[-1][0],
    'domains': {'github.com': 12, 'youtube.com': 10, 'google.com': 8, 'bbc.co.uk': 5, 'wikipedia.org': 6, 'stackoverflow.com': 4},
    'firstDomain': 'github.com', 'firstDur': 30,
}

# ---------------- Firefox places.sqlite (dated 2023: exercises the TOO_OLD fallback) ----------------
f0 = ts(2023, 3, 14, 9)
ff_rows = []
def fadd(url, n, start, step=100):
    for i in range(n):
        ff_rows.append((start + i * step, url % i if '%' in url else url))
fadd('https://www.mozilla.org/en-US/page%d', 8, f0)
fadd('https://old.reddit.com/r/test/%d', 4, f0 + 2000)
fadd('https://www.reddit.com/r/other/%d', 3, f0 + 2600)
fadd('https://www.amazon.de/dp/%d', 5, f0 + 3500)
fadd('https://twitter.com/user/status/%d', 2, f0 + 4500)
fadd('https://t.co/short%d', 2, f0 + 4800)
fadd('https://en.wikipedia.org/wiki/F%d', 5, f0 + 5500)
fadd('http://localhost:8080/x%d', 2, f0 + 6500)
fadd('about:preferences#%d', 2, f0 + 6700)
ff_rows.sort()
p = fresh('places.sqlite')
db = sqlite3.connect(p)
db.executescript("""
CREATE TABLE moz_places(id INTEGER PRIMARY KEY, url LONGVARCHAR, title LONGVARCHAR, rev_host LONGVARCHAR, visit_count INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0 NOT NULL, typed INTEGER DEFAULT 0 NOT NULL, frecency INTEGER DEFAULT -1 NOT NULL, last_visit_date INTEGER);
CREATE TABLE moz_historyvisits(id INTEGER PRIMARY KEY, from_visit INTEGER, place_id INTEGER, visit_date INTEGER, visit_type INTEGER, session INTEGER);
""")
for i, (t, url) in enumerate(ff_rows, start=1):
    db.execute("INSERT INTO moz_places(id,url,title,visit_count) VALUES(?,?,?,1)", (i, url, 'page'))
    db.execute("INSERT INTO moz_historyvisits(id,place_id,visit_date,visit_type) VALUES(?,?,?,1)", (i, i, t * 1000000 + 654321, ))
db.commit(); db.close()
kept_ff = [r for r in ff_rows if r[1].startswith('http') and 'localhost' not in r[1]]
expected['firefox'] = {
    'file': 'places.sqlite', 'kept': len(kept_ff), 'first': kept_ff[0][0], 'last': kept_ff[-1][0],
    'domains': {'mozilla.org': 8, 'reddit.com': 7, 'amazon.com': 5, 'x.com': 4, 'wikipedia.org': 5},
}

# ---------------- Google Takeout History.json (descending, like the real export) ----------------
k0 = ts(2026, 11, 10, 8)
tk = []
def kadd(url, n, start, step=240):
    for i in range(n):
        tk.append((start + i * step, url % i if '%' in url else url))
kadd('https://www.nytimes.com/2026/11/%d/world.html', 6, k0)
kadd('https://medium.com/@someone/post-%d', 5, k0 + 3000)
kadd('https://github.com/org/repo/issues/%d', 4, k0 + 5000)
kadd('https://mail.google.com/mail/u/0/#inbox/%d', 5, k0 + 7000)
kadd('https://www.coursera.org/learn/course-%d', 4, k0 + 9000)
kadd('chrome://settings/%d', 2, k0 + 11000)
tk.sort(reverse=True)
entries = [{'page_transition': 'LINK', 'title': 't', 'url': u, 'client_id': 'abc', 'time_usec': t * 1000000 + 42} for t, u in tk]
with open(fresh('takeout-history.json'), 'w') as f:
    json.dump({'Browser History': entries}, f)
kept_tk = [r for r in tk if r[1].startswith('http')]
expected['takeout'] = {
    'file': 'takeout-history.json', 'kept': len(kept_tk), 'first': min(r[0] for r in kept_tk), 'last': max(r[0] for r in kept_tk),
    'domains': {'nytimes.com': 6, 'medium.com': 5, 'github.com': 4, 'google.com': 5, 'coursera.org': 4},
}

# ---------------- negative fixtures ----------------
with open(fresh('not-history.txt'), 'w') as f:
    f.write('This is just a text file, not a browser history.\n')
db = sqlite3.connect(fresh('other.sqlite'))
db.execute('CREATE TABLE notes(id INTEGER PRIMARY KEY, body TEXT)'); db.execute("INSERT INTO notes(body) VALUES('hello')"); db.commit(); db.close()
db = sqlite3.connect(fresh('empty-history'))
db.executescript("CREATE TABLE urls(id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, typed_count INTEGER, last_visit_time INTEGER, hidden INTEGER);"
                 "CREATE TABLE visits(id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER, visit_duration INTEGER);")
db.commit(); db.close()
with open(fresh('broken.json'), 'w') as f:
    f.write('{"Browser History": [ {"url": "https://a.com", "time_usec": ')
with open(fresh('json-not-history.json'), 'w') as f:
    json.dump({'hello': 'world'}, f)

with open(os.path.join(HERE, 'expected.json'), 'w') as f:
    json.dump(expected, f, indent=1)
print('fixtures written:', {k: v['kept'] for k, v in expected.items()})
