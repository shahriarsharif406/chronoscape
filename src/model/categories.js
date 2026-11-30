// Nine categories, a ~150-entry domain dictionary, keyword rules, TLD rules.
export const CATS = [
  { id: 'learn', label: 'Learning', color: '#2EE6A8' },
  { id: 'dev', label: 'Code & AI', color: '#3DB8FF' },
  { id: 'video', label: 'Video & music', color: '#FF5A5F' },
  { id: 'social', label: 'Social', color: '#FF8AD8' },
  { id: 'news', label: 'News', color: '#FFC233' },
  { id: 'shop', label: 'Shopping', color: '#FF9A3C' },
  { id: 'work', label: 'Work & tools', color: '#A98BFF' },
  { id: 'maps', label: 'Maps & travel', color: '#7BE05A' },
  { id: 'other', label: 'Other', color: '#D9C2A0' },
];
export const CAT_INDEX = Object.fromEntries(CATS.map((c, i) => [c.id, i]));

const GROUPS = {
  learn:
    'wikipedia.org coursera.org khanacademy.org ted.com arxiv.org edx.org udemy.com udacity.com duolingo.com britannica.com nasa.gov esa.int ' +
    'nationalgeographic.com scholar.google.com jstor.org researchgate.net quizlet.com brilliant.org mit.edu stanford.edu harvard.edu ocw.mit.edu ' +
    'wolframalpha.com sciencedirect.com nature.com springer.com pubmed.gov nih.gov merriam-webster.com dictionary.com goodreads.com coursehero.com ' +
    'codecademy.com freecodecamp.org pluralsight.com skillshare.com openstax.org scribd.com',
  dev:
    'github.com stackoverflow.com developer.mozilla.org threejs.org discourse.threejs.org npmjs.com python.org w3schools.com dev.to kaggle.com huggingface.co ' +
    'codepen.io vercel.com devpost.com chatgpt.com claude.ai openai.com anthropic.com gemini.google.com perplexity.ai gitlab.com bitbucket.org replit.com ' +
    'netlify.com heroku.com cloudflare.com aws.amazon.com digitalocean.com docker.com kubernetes.io stackexchange.com leetcode.com hackerrank.com ' +
    'readthedocs.io pypi.org crates.io rust-lang.org golang.org nodejs.org reactjs.org react.dev vuejs.org angular.io tailwindcss.com jsfiddle.net ' +
    'colab.research.google.com supabase.com firebase.google.com lablab.ai hackernoon.com producthunt.com ycombinator.com hashnode.com',
  video:
    'youtube.com twitch.tv netflix.com spotify.com vimeo.com dailymotion.com soundcloud.com hulu.com disneyplus.com primevideo.com imdb.com bilibili.com ' +
    'crunchyroll.com tiktok.com deezer.com music.apple.com bandcamp.com',
  social:
    'reddit.com x.com facebook.com instagram.com linkedin.com pinterest.com tumblr.com discord.com snapchat.com whatsapp.com telegram.org threads.net ' +
    'quora.com mastodon.social bsky.app messenger.com medium.com',
  news:
    'bbc.com bbc.co.uk reuters.com theguardian.com aljazeera.com nytimes.com cnn.com washingtonpost.com bloomberg.com apnews.com forbes.com ' +
    'techcrunch.com theverge.com wired.com arstechnica.com dawn.com thedailystar.net prothomalo.com weather.com accuweather.com espn.com',
  shop:
    'amazon.com ebay.com etsy.com aliexpress.com alibaba.com walmart.com target.com daraz.com.bd flipkart.com shopify.com temu.com shein.com ' +
    'bestbuy.com ikea.com newegg.com',
  work:
    'notion.so figma.com canva.com slack.com trello.com asana.com zoom.us docs.google.com drive.google.com mail.google.com outlook.com office.com ' +
    'dropbox.com airtable.com miro.com calendar.google.com linear.app atlassian.net monday.com evernote.com grammarly.com',
  maps:
    'openstreetmap.org booking.com tripadvisor.com airbnb.com expedia.com skyscanner.com timeanddate.com google.com/maps maps.google.com strava.com ' +
    'kayak.com agoda.com uber.com lonelyplanet.com',
  other: 'google.com bing.com duckduckgo.com yahoo.com chess.com ecosia.org baidu.com yandex.com',
};

const DICT = new Map();
for (const [cat, list] of Object.entries(GROUPS)) for (const d of list.split(/\s+/)) DICT.set(d, CAT_INDEX[cat]);

const KEYWORDS = [
  [/(news|times|herald|gazette|tribune|daily|journal)/, 'news'],
  [/(shop|store|buy|mall|cart|bazaar|deals)/, 'shop'],
  [/(learn|course|academy|school|tutor|study|univers|college|edu)/, 'learn'],
  [/(code|dev|git|api|docs|npm|sdk|hack|stack|compiler)/, 'dev'],
  [/(tube|video|tv|stream|movie|film|watch|anime|music|radio|play)/, 'video'],
  [/(social|chat|forum|community|friends)/, 'social'],
  [/(map|travel|hotel|flight|trip|tour|booking|ride)/, 'maps'],
  [/(mail|office|calendar|meet|drive|workspace|crm|invoice)/, 'work'],
];

export function categorize(domain) {
  const hit = DICT.get(domain);
  if (hit !== undefined) return hit;
  if (/\.edu(\.[a-z]{2})?$/.test(domain) || /\.ac\.[a-z]{2}$/.test(domain)) return CAT_INDEX.learn;
  if (/\.gov(\.[a-z]{2})?$/.test(domain)) return CAT_INDEX.news;
  const sld = domain.split('.')[0];
  for (const [re, id] of KEYWORDS) if (re.test(sld)) return CAT_INDEX[id];
  return CAT_INDEX.other;
}

export const DICT_SIZE = DICT.size;
