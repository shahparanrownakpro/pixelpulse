#!/usr/bin/env python3
"""Builds the PixelPulse multi-page static site into ../pixelpulse/.
Shared header/footer/form live here so every page stays consistent."""
import json, os, html

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
BASE = "https://shahparanrownak.net"
MAIN = "https://adsmarketers.com/"
DATE = "2026-12-15"

NAV = [
    ("/what-we-check/", "What we check"),
    ("/how-it-works/", "How it works"),
    ("/pricing/", "Pricing"),
    ("/faq/", "FAQ"),
]

LOGO_SVG = ('<svg viewBox="0 0 36 36" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">'
            '<stop offset="0" stop-color="#5a0099"/><stop offset=".5" stop-color="#8f00ff"/><stop offset="1" stop-color="#c07fff"/>'
            '</linearGradient></defs><rect width="36" height="36" rx="11" fill="url(#lg)"/>'
            '<path d="M6 19h6l3-8 5 14 3-6h7" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>')

ORG = {"@type": "Organization", "@id": MAIN + "#org", "name": "Ads Marketers", "url": MAIN,
       "logo": MAIN + "assets/logo.png",
       "parentOrganization": {"@type": "Organization", "name": "Ads Marketers Technologies"}}
SITE = {"@type": "WebSite", "@id": BASE + "/#website", "url": BASE + "/", "name": "PixelPulse",
        "publisher": {"@id": MAIN + "#org"}, "inLanguage": "en-US"}

# ---------------- FAQ content (single source for page + schema) ----------------
FAQ = [
    ("How do I know if my Meta Pixel is working correctly?",
     "A pixel can load and still send wrong data. Check that every key event (PageView, ViewContent, AddToCart, InitiateCheckout, Purchase) fires once, carries the right value and currency, and has an event ID so it can be matched with Conversions API events. PixelPulse checks all of this for you."),
    ("Why are my Facebook purchase events duplicated?",
     "Duplicates usually happen when more than one system sends events to the same pixel, for example a theme code snippet plus a tracking app, Google Tag Manager plus the Shopify Facebook & Instagram app, or browser and server events without a shared event ID."),
    ("Why do my purchases show no value in Meta Ads Manager?",
     "The Purchase event is reaching Meta without the value and currency parameters, or one source (often the server-side connection) sends them while another does not. Without a value, Meta cannot report revenue or use value-based bidding."),
    ("What is the Meta Conversions API and do I need it?",
     "The Conversions API (CAPI) sends events from your server directly to Meta, so ad blockers and browser privacy limits cannot stop them. If Meta ads are a meaningful sales channel for your store, running the Pixel and CAPI together, with deduplication, gives Meta more complete data to optimize your ads."),
    ("What is event deduplication?",
     "When the same event is sent by both the browser Pixel and the Conversions API, Meta needs a matching event name and event ID on both so it can count the event once. Without a shared event ID, one purchase can be counted twice."),
    ("What is Event Match Quality?",
     "Event Match Quality is a score in Meta Events Manager that shows how well the customer information sent with your events (such as hashed email or phone) helps Meta match them to Facebook and Instagram accounts. Better matching usually means better ad delivery and attribution."),
    ("Can you check my Conversions API from the outside?",
     "Partly. The free check looks at what your store sends from the browser, which shows whether events are set up for deduplication. Server-side events and Purchase tracking can only be fully verified with access to your Meta Events Manager, which is part of the Full Audit."),
    ("Do you need my password or admin access?",
     "No. The free check only looks at your public store pages. For a Full Audit or a fix, you add us as a partner in your Meta Business account, which you can remove at any time. We never ask for your passwords."),
    ("Which platforms do you support?",
     "Shopify and WooCommerce are our main focus. We can also check stores on Shopify Plus, BigCommerce, Wix, Squarespace, Magento (Adobe Commerce), Webflow and custom-coded sites."),
    ("How long does the free check take?",
     "You will receive your tracking report by email within 48 hours of sending your store URL."),
    ("Is PixelPulse made by Meta?",
     "No. PixelPulse is an independent tool and service by Ads Marketers. It is not affiliated with, endorsed by or sponsored by Meta Platforms, Inc."),
]

def faq_schema(items):
    return {"@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in items]}

def faq_html(items):
    return "\n".join(f'<details><summary>{html.escape(q)}</summary><p>{html.escape(a)}</p></details>' for q, a in items)

def crumbs_schema(trail):
    return {"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": n, "item": BASE + u} for i, (u, n) in enumerate(trail)]}

def crumbs_html(trail):
    lis = []
    for i, (u, n) in enumerate(trail):
        if i == len(trail) - 1:
            lis.append(f'<li aria-current="page">{n}</li>')
        else:
            lis.append(f'<li><a href="{u}">{n}</a></li>')
    return '<nav aria-label="Breadcrumb"><ol class="crumbs">' + "".join(lis) + "</ol></nav>"

# ---------------- shared blocks ----------------
PLATFORMS = ["Shopify", "Shopify Plus", "WooCommerce", "BigCommerce", "Wix", "Squarespace",
             "Magento / Adobe Commerce", "Webflow", "Custom-coded site", "Other"]
SPEND = ["Not running Meta ads yet", "Under $1,000", "$1,000 – $5,000", "$5,000 – $20,000",
         "$20,000 – $50,000", "$50,000 – $100,000", "$100,000+"]
ISSUES = ["ROAS or results suddenly dropped", "Purchases not showing in Ads Manager",
          "Duplicate or inflated conversions", "Purchase value or revenue missing",
          "Setting up Conversions API (CAPI)", "Low Event Match Quality",
          "Catalog / dynamic product ads not matching", "Moved theme, checkout or platform",
          "Just want a health check", "Not sure"]
SETUP = ["Shopify Facebook & Instagram app", "Official WooCommerce Meta plugin", "Google Tag Manager",
         "Server-side GTM or tracking gateway", "Third-party tracking app", "Pixel code in theme",
         "A developer or agency set it up", "Not sure"]

DIAL = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "dial_codes.json")))
POPULAR = ["US", "CA", "GB", "AU", "AE", "BD", "IN", "DE", "SG", "NZ"]
def flag(cc):
    return "".join(chr(127397 + ord(c)) for c in cc)
def dial_opts():
    by = {r: (n, c) for n, r, c in DIAL}
    def o(r):
        n, c = by[r]
        sel = " selected" if r == "US" else ""
        return f'<option value="{r}:+{c}" data-l="{flag(r)} +{c}"{sel}>{flag(r)} {html.escape(n)} (+{c})</option>'
    top = "".join(o(r) for r in POPULAR if r in by)
    rest = "".join(o(r) for n, r, c in DIAL if r not in POPULAR).replace(" selected", "")
    return f'<optgroup label="Popular">{top}</optgroup><optgroup label="All countries">{rest}</optgroup>'
DIAL_OPTS = None

def opts(lst, placeholder=None):
    o = f'<option value="" disabled selected>{placeholder}</option>' if placeholder else ""
    return o + "".join(f"<option>{html.escape(x)}</option>" for x in lst)

def form(full=True, fid="audit"):
    extra = ""
    if full:
        extra = f'''
        <label for="setup-{fid}">How is tracking set up now?</label>
        <select id="setup-{fid}" name="setup">{opts(SETUP, "Choose one")}</select>
        <label for="notes-{fid}">Anything else? <span class="opt">(optional)</span></label>
        <textarea id="notes-{fid}" name="notes" maxlength="1000" placeholder="e.g. Purchases in Ads Manager are double what Shopify shows"></textarea>'''
    return f'''
    <div class="card form-card" id="{fid}">
      <span class="chip plain" style="margin-bottom:14px"><span class="live" aria-hidden="true"></span>Free checks open this month</span>
      <h2>Get your free tracking check</h2>
      <p class="small">We check your store's public pages and email you a short report with every issue we find.</p>
      <form action="/send.php" method="POST">
        <label for="store-{fid}">Store URL</label>
        <input id="store-{fid}" name="store" type="url" inputmode="url" autocomplete="url" placeholder="https://yourstore.com" required>
        <label for="email-{fid}">Work email</label>
        <input id="email-{fid}" name="email" type="email" autocomplete="email" placeholder="you@yourstore.com" required>
        <label for="phone-{fid}">Mobile / WhatsApp number</label>
        <div class="phone">
          <div class="cc"><span class="cc-l" aria-hidden="true">🇺🇸 +1</span><select id="cc-{fid}" name="cc" aria-label="Country code">{dial_opts()}</select></div>
          <input id="phone-{fid}" name="phone" type="tel" inputmode="tel" autocomplete="tel-national" placeholder="555 123 4567" pattern="[0-9 ()+.-]{{5,20}}" required>
        </div>
        <div class="two">
          <div>
            <label for="platform-{fid}">Platform</label>
            <select id="platform-{fid}" name="platform">{opts(PLATFORMS)}</select>
          </div>
          <div>
            <label for="spend-{fid}">Monthly Meta ad spend</label>
            <select id="spend-{fid}" name="spend">{opts(SPEND, "Choose a range")}</select>
          </div>
        </div>
        <label for="issue-{fid}">What's the main problem?</label>
        <select id="issue-{fid}" name="issue">{opts(ISSUES, "Choose one")}</select>{extra}
        <div class="hp" aria-hidden="true"><label for="website-{fid}">Leave this empty</label><input id="website-{fid}" name="website" tabindex="-1" autocomplete="off"></div>
        <p class="err" role="alert">Please enter a valid store URL (starting with https://) and email.</p>
        <button class="btn btn-p" type="submit">Send me my report <span class="arr" aria-hidden="true">↗</span></button>
        <p class="privacy">Report delivered within 48 hours. No spam, ever.</p>
      </form>
    </div>'''

def head(title, desc, path, schema_graph, noindex=False):
    url = BASE + path
    robots = "noindex, follow" if noindex else "index, follow, max-image-preview:large, max-snippet:-1"
    ld = json.dumps({"@context": "https://schema.org", "@graph": [ORG, SITE] + schema_graph}, ensure_ascii=False, indent=1)
    t = html.escape(title); d = html.escape(desc)
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{t}</title>
<meta name="description" content="{d}">
<link rel="canonical" href="{url}">
<meta name="robots" content="{robots}">
<meta name="author" content="Ads Marketers">
<meta name="theme-color" content="#8f00ff">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta property="og:type" content="website">
<meta property="og:site_name" content="PixelPulse by Ads Marketers">
<meta property="og:title" content="{t}">
<meta property="og:description" content="{d}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{BASE}/og-image.png?v=2">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="PixelPulse – Free Meta Pixel and Conversions API checker">
<meta property="og:locale" content="en_US">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{t}">
<meta name="twitter:description" content="{d}">
<meta name="twitter:image" content="{BASE}/og-image.png?v=2">
<script type="application/ld+json">
{ld}
</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800&family=Inter:wght@400;500;600;700&family=Instrument+Serif:ital@1&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/style.css?v=4">
<noscript><style>.rv{{opacity:1;transform:none}}</style></noscript>
</head>
<body>
'''

def header(active):
    lis = "".join(
        f'<li><a href="{u}"{" aria-current=\"page\"" if u == active else ""}>{n}</a></li>' for u, n in NAV)
    mlinks = "".join(
        f'<a href="{u}"{" aria-current=\"page\"" if u == active else ""}>{n}<span aria-hidden="true">→</span></a>' for u, n in NAV)
    return f'''<div class="topbar">PixelPulse is a product of <a href="{MAIN}">Ads Marketers</a>, a full-funnel growth agency for e-commerce brands. <a href="{MAIN}">Visit main site →</a></div>
<header>
  <div class="nav">
    <a href="/" class="logo">{LOGO_SVG}<span><b>PixelPulse</b><small>by Ads Marketers</small></span></a>
    <nav aria-label="Main">
      <ul>{lis}<li><a class="ext" href="{MAIN}">Ads Marketers ↗</a></li></ul>
    </nav>
    <div class="nav-r">
      <a href="/free-check/" class="btn btn-p">Free check</a>
      <button class="menu-btn" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="mnav"><span></span></button>
    </div>
  </div>
  <nav class="mnav" id="mnav" aria-label="Mobile">{mlinks}<a href="/free-check/">Free tracking check<span aria-hidden="true">→</span></a><a class="ext" href="{MAIN}">Ads Marketers main site<span aria-hidden="true">↗</span></a></nav>
</header>
<main>
'''

AM_BAND = f'''
<section style="padding-top:0">
  <div class="wrap">
    <div class="card am-band rv">
      <div>
        <span class="chip"><i>✦</i>Built by Ads Marketers</span>
        <h2>Need more than tracking? <span class="serif">We grow brands.</span></h2>
        <p>PixelPulse is made by Ads Marketers, a full-funnel growth agency and technology company for D2C and e-commerce brands. Our team runs media buying, conversion tracking, creative, web development and growth strategy, and built the Net Profit Plugin.</p>
        <ul><li>Media Buying</li><li>Conversion Tracking</li><li>Creative &amp; Video</li><li>Web Development</li><li>Growth Strategy</li><li>Net Profit Plugin</li></ul>
      </div>
      <div class="btns">
        <a href="{MAIN}" class="btn btn-p">Visit Ads Marketers <span class="arr" aria-hidden="true">↗</span></a>
        <a href="{MAIN}" class="btn btn-g">Get a free growth audit</a>
      </div>
    </div>
  </div>
</section>'''

def cta(title_html="Stop guessing. Know your <span class=\"serif\">tracking works.</span>"):
    return f'''
<section>
  <div class="wrap">
    <div class="cta rv">
      <h2>{title_html}</h2>
      <p class="lead">Your free tracking check takes one minute to request.</p>
      <a href="/free-check/" class="btn btn-p">Check my store free <span class="arr" aria-hidden="true">↗</span></a>
    </div>
  </div>
</section>'''

FOOTER = f'''
</main>
<footer>
  <div class="wrap">
    <div class="foot">
      <a href="{MAIN}" aria-label="Ads Marketers – Grow with Experts"><img src="{MAIN}assets/logo.png" alt="Ads Marketers – Grow with Experts" width="188" height="28" loading="lazy"></a>
      <nav aria-label="Footer">
        <a href="/what-we-check/">What we check</a>
        <a href="/how-it-works/">How it works</a>
        <a href="/pricing/">Pricing</a>
        <a href="/faq/">FAQ</a>
        <a href="/free-check/">Free check</a>
        <a href="/privacy/">Privacy</a>
        <a href="{MAIN}">Ads Marketers ↗</a>
      </nav>
      <div>© <span id="yr">2026</span> Ads Marketers Technologies</div>
    </div>
    <p class="disclaimer">PixelPulse is an independent service and is not affiliated with, endorsed by or sponsored by Meta Platforms, Inc. Meta, Facebook and Instagram are trademarks of Meta Platforms, Inc. Shopify and WooCommerce are trademarks of their respective owners.</p>
  </div>
</footer>
<script src="/assets/main.js?v=3" defer></script>
<script src="/assets/track.js?v=3" defer></script>
</body>
</html>
'''

def page_hero(trail, chip, h1, lead, center=False):
    return f'''
<section class="page-hero{' center' if center else ''}">
  <div class="gridbg" aria-hidden="true"></div><div class="glow a" aria-hidden="true"></div>
  <div class="wrap{' center' if center else ''}" style="position:relative">
    {crumbs_html(trail)}
    <span class="chip"><i>✦</i>{chip}</span>
    <h1>{h1}</h1>
    <p class="lead">{lead}</p>
  </div>
</section>'''

# ---------------- reusable content blocks ----------------
CHECKS = [
    ("PIXEL", "Pixel installed", "Pixel ID found, and no extra or old pixels firing."),
    ("EVENTS", "Key events fire", "PageView, ViewContent, AddToCart and InitiateCheckout on the right pages."),
    ("DUPES", "No duplicates", "Each event fires once per action, not twice or three times."),
    ("DEDUP", "Event IDs", "Browser events carry an event ID so they can be matched with CAPI events."),
    ("PARAMS", "Value &amp; currency", "Product IDs, value and currency are sent for catalog ads and bidding."),
    ("MATCH", "Advanced matching", "Hashed customer data is sent to help Meta match visitors to ad clicks."),
    ("COOKIES", "_fbp &amp; _fbc", "Browser and click ID cookies are set so ad clicks can be attributed."),
    ("STACK", "Tracking setup", "Which app, GTM container or code sends events, and where conflicts come from."),
]
CHECKS_HTML = '<div class="checks">' + "".join(
    f'<div class="card check rv"><span class="tag">{t}</span><b>{b}</b><span>{s}</span></div>' for t, b, s in CHECKS) + "</div>"

REPORT = '''
<div class="card report" role="img" aria-label="Sample PixelPulse report with a tracking score of 58 out of 100">
  <div class="report-head">
    <div class="score"><div class="ring"><b>58</b></div><div><b style="font-family:var(--fh)">Tracking score</b><small style="display:block;color:var(--muted)">yourstore.com · Shopify</small></div></div>
    <span class="status">Needs work</span>
  </div>
  <div class="row"><i class="dot ok"></i><div><b>Pixel found and loading</b><small>1 pixel detected on all pages</small></div></div>
  <div class="row"><i class="dot bad"></i><div><b>AddToCart fires twice</b><small>Theme code and an app both send it, so cart adds are doubled</small></div></div>
  <div class="row"><i class="dot bad"></i><div><b>No event ID on browser events</b><small>Meta can't deduplicate these with Conversions API events</small></div></div>
  <div class="row"><i class="dot warn"></i><div><b>ViewContent missing content_ids</b><small>Catalog and dynamic product ads can't match products</small></div></div>
  <div class="row"><i class="dot ok"></i><div><b>_fbp and _fbc cookies set</b><small>Ad clicks can be attributed</small></div></div>
</div>
<p class="sample-label">Sample report for illustration</p>'''

ICONS = {
    "dup": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
    "usd": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
    "no": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M4.9 4.9l14.2 14.2"/></svg>',
}
PROBLEMS = f'''
<div class="grid3">
  <div class="card pcard rv"><div class="ic">{ICONS["dup"]}</div><h3>Duplicate events</h3><p>A theme snippet, a tracking app and Google Tag Manager all firing the same pixel. Meta counts one sale as two, and your ROAS looks better than it really is.</p></div>
  <div class="card pcard rv"><div class="ic">{ICONS["usd"]}</div><h3>Missing purchase value</h3><p>Purchases arrive without a value or currency, so Meta can't tell a $20 order from a $400 one, and value-based bidding stops working.</p></div>
  <div class="card pcard rv"><div class="ic">{ICONS["no"]}</div><h3>Lost conversions</h3><p>Ad blockers and browser privacy settings stop many browser events. Without the Conversions API set up correctly, those sales never reach Meta.</p></div>
</div>'''

PRICES = [
    ("Free Check", "$0", "", "See what your store sends from the browser.",
     ["Tracking score", "Browser event check", "Duplicate &amp; parameter check", "Email report"], "Get free check", False),
    ("Full Audit", "$99", "", "The full picture, including server-side events.",
     ["Everything in Free", "Events Manager review", "CAPI &amp; deduplication check", "Event Match Quality review", "Video walkthrough"], "Book audit", False),
    ("Fix It For Me", "$249", " – $399", "We set up and repair your tracking end to end.",
     ["Full Audit included", "Pixel + Conversions API setup", "Duplicates removed", "Purchase event tested", "Before &amp; after report"], "Get it fixed", True),
    ("Monitoring", "$29", "/mo", "Know the day your tracking breaks.",
     ["Weekly automatic re-check", "Email alert when events break", "Monthly health summary", "Cancel anytime"], "Start monitoring", False),
]
def prices_html():
    out = []
    for n, a, sm, d, feats, btn, pop in PRICES:
        lis = "".join(f"<li>{f}</li>" for f in feats)
        out.append(f'''<div class="card price{' pop' if pop else ''} rv">{'<span class="pill">Most popular</span>' if pop else ''}
        <span class="name">{n}</span><div class="amt">{a}{f'<small>{sm}</small>' if sm else ''}</div>
        <p class="desc">{d}</p><ul>{lis}</ul>
        <a href="/free-check/" class="btn {'btn-p' if pop else 'btn-g'}">{btn}</a></div>''')
    return '<div class="prices">' + "".join(out) + '</div><p class="note">The $99 audit fee is credited toward the fix if you upgrade within 14 days.</p>'

OFFERS = {"@type": "WebApplication", "@id": BASE + "/#app", "name": "PixelPulse", "url": BASE + "/",
          "applicationCategory": "BusinessApplication", "operatingSystem": "Web",
          "description": "Meta Pixel and Conversions API (CAPI) tracking checker and audit service for Shopify and WooCommerce stores.",
          "provider": {"@id": MAIN + "#org"},
          "offers": [
              {"@type": "Offer", "name": "Free Tracking Check", "price": "0", "priceCurrency": "USD", "url": BASE + "/free-check/"},
              {"@type": "Offer", "name": "Full Tracking Audit", "price": "99", "priceCurrency": "USD", "url": BASE + "/pricing/"},
              {"@type": "Offer", "name": "Fix It For Me", "priceCurrency": "USD", "url": BASE + "/pricing/",
               "priceSpecification": {"@type": "PriceSpecification", "minPrice": "249", "maxPrice": "399", "priceCurrency": "USD"}},
              {"@type": "Offer", "name": "Tracking Monitoring", "price": "29", "priceCurrency": "USD", "url": BASE + "/pricing/",
               "priceSpecification": {"@type": "UnitPriceSpecification", "price": "29", "priceCurrency": "USD", "billingDuration": "P1M"}}]}

STEPS = [
    ("Send your store URL", "Fill in the short form with your store URL, email, platform and the main problem you see. No passwords, no app installs. We only look at the public pages of your store."),
    ("We walk your store like a shopper", "We visit your home page, a product page, add an item to the cart and open checkout, without placing an order, and record every event your store sends to Meta along the way."),
    ("Get your free report", "Within 48 hours you get an email with your tracking score out of 100, every issue we found, what it means for your ads and how to fix it."),
    ("Fix it, or let us", "Use our notes to fix it yourself, or book a Full Audit to check server-side events in Events Manager, or let us set up and repair everything for you."),
]

def steps_html(items):
    return '<div class="grid3 steps" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">' + "".join(
        f'<div class="card step rv"><h3>{t}</h3><p>{d}</p></div>' for t, d in items) + "</div>"

def links3(exclude):
    cards = [
        ("/what-we-check/", "What we check", "The 8 tracking checks we run on every store, and a sample report."),
        ("/how-it-works/", "How it works", "From your store URL to a clear report in four simple steps."),
        ("/pricing/", "Pricing", "Start free. Pay only if you want a full audit or a done-for-you fix."),
        ("/faq/", "FAQ", "Answers about Pixel, Conversions API, deduplication and Event Match Quality."),
    ]
    cards = [c for c in cards if c[0] != exclude][:3]
    head_html = '' if exclude == "/" else '<div class="center rv"><h2 style="font-size:clamp(24px,3vw,32px)">Keep exploring</h2></div>'
    return head_html + '<div class="links3">' + "".join(
        f'<a class="card lcard rv" href="{u}"><h3>{t}</h3><p>{d}</p><span class="go">Read more →</span></a>' for u, t, d in cards) + "</div>"

def write(path, content):
    d = os.path.join(OUT, path.strip("/"))
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "index.html"), "w") as f:
        f.write(content)

# ================= PAGES =================
# HOME
home = head("Free Meta Pixel & Conversions API Checker | PixelPulse by Ads Marketers",
            "Is your Meta Pixel or Conversions API broken? Get a free tracking check for your Shopify or WooCommerce store. We find duplicate events, missing purchase values and dedup errors, then fix them.",
            "/", [OFFERS, faq_schema(FAQ[:4])]) + header("/") + f'''
<section class="hero" id="top">
  <div class="gridbg" aria-hidden="true"></div>
  <div class="glow a" aria-hidden="true"></div><div class="glow b" aria-hidden="true"></div>
  <div class="wrap hero-grid">
    <div>
      <span class="chip"><i>✦</i>Free Meta Pixel &amp; CAPI Checker for US stores</span>
      <h1>Is your Meta Pixel <span class="serif">lying</span> to your ads?</h1>
      <p class="lead">Duplicate purchases, missing order values, events that never reach Meta. Broken tracking quietly teaches your ads to optimize for the wrong people. Get a free tracking check for your Shopify or WooCommerce store and see exactly what's wrong.</p>
      <div class="cta-row">
        <a href="#audit" class="btn btn-p">Check my store free <span class="arr" aria-hidden="true">↗</span></a>
        <a href="/what-we-check/" class="btn btn-g">See what we check</a>
      </div>
      <div class="ticks"><span>No login or password</span><span>Shopify &amp; WooCommerce</span><span>Plain-English report</span></div>
    </div>
    {form(full=False)}
  </div>
</section>

<div class="strip" aria-hidden="true"><div class="strip-track">
  <span>Pixel Health</span><span>Conversions API</span><span>Event Deduplication</span><span>Event Match Quality</span><span>Purchase Value</span><span>Catalog Ads</span><span>Shopify</span><span>WooCommerce</span>
  <span>Pixel Health</span><span>Conversions API</span><span>Event Deduplication</span><span>Event Match Quality</span><span>Purchase Value</span><span>Catalog Ads</span><span>Shopify</span><span>WooCommerce</span>
</div></div>

<section style="padding-bottom:0">
  <div class="wrap">
    <article class="card define rv">
      <h2>What is PixelPulse?</h2>
      <p><strong>PixelPulse is a Meta Pixel and Conversions API (CAPI) checker for Shopify and WooCommerce stores.</strong> It walks through a store like a real shopper (home page, product page, cart and checkout) and records every event the store sends to Meta. It then reports duplicate events, missing purchase values, missing event IDs needed for deduplication and missing advanced matching data, with a tracking score out of 100.</p>
      <p>PixelPulse is built by <a href="{MAIN}">Ads Marketers</a>, a full-funnel growth agency for D2C and e-commerce brands. Store owners can fix issues themselves using the report, or book a full audit or a done-for-you fix.</p>
    </article>
  </div>
</section>

<section>
  <div class="wrap">
    <div class="center rv">
      <span class="chip"><i>!</i>Why it matters</span>
      <h2>Your ads are only as smart as <span class="serif">your tracking</span></h2>
      <p class="lead">Meta's algorithm learns from the events your store sends. When those events are wrong, every dollar you spend is optimized on bad data.</p>
    </div>
    {PROBLEMS}
  </div>
</section>

<section class="alt">
  <div class="wrap report-grid">
    <div class="rv">
      <span class="chip"><i>✦</i>Your report</span>
      <h2>Clear answers, <span class="serif">not a wall of code</span></h2>
      <p class="lead">Every issue comes with what it means for your ads and how to fix it, written for store owners, not developers.</p>
      <div class="cta-row" style="margin-top:26px"><a href="/what-we-check/" class="btn btn-g">See all 8 checks →</a></div>
    </div>
    <div class="rv">{REPORT}</div>
  </div>
</section>

<section>
  <div class="wrap">
    <div class="center rv">
      <span class="chip"><i>→</i>Explore</span>
      <h2>Everything about <span class="serif">PixelPulse</span></h2>
    </div>
    {links3("/")}
  </div>
</section>
{AM_BAND}
{cta()}
''' + FOOTER
write("/", home)

# WHAT WE CHECK
tr = [("/", "Home"), ("/what-we-check/", "What we check")]
compare = '''
<div class="tbl-wrap rv"><table class="compare">
<thead><tr><th>Check</th><th>Free Check</th><th>Full Audit</th></tr></thead>
<tbody>
<tr><td>Pixel installed, extra or old pixels</td><td class="y">✓</td><td class="y">✓</td></tr>
<tr><td>Browser events on each page</td><td class="y">✓</td><td class="y">✓</td></tr>
<tr><td>Duplicate events</td><td class="y">✓</td><td class="y">✓</td></tr>
<tr><td>Value, currency &amp; content_ids</td><td class="y">✓</td><td class="y">✓</td></tr>
<tr><td>Event IDs for deduplication</td><td class="y">✓</td><td class="y">✓</td></tr>
<tr><td>_fbp / _fbc cookies</td><td class="y">✓</td><td class="y">✓</td></tr>
<tr><td>Server-side (CAPI) events received</td><td class="n">–</td><td class="y">✓</td></tr>
<tr><td>Purchase event tested end to end</td><td class="n">–</td><td class="y">✓</td></tr>
<tr><td>Event Match Quality review</td><td class="n">–</td><td class="y">✓</td></tr>
<tr><td>Events Manager diagnostics</td><td class="n">–</td><td class="y">✓</td></tr>
<tr><td>Video walkthrough</td><td class="n">–</td><td class="y">✓</td></tr>
</tbody></table></div>'''
p = head("What We Check: Meta Pixel, CAPI & Deduplication Audit | PixelPulse",
         "The 8 tracking checks PixelPulse runs on your Shopify or WooCommerce store: pixel install, key events, duplicates, event IDs, value and currency, advanced matching, cookies and setup conflicts.",
         "/what-we-check/", [crumbs_schema(tr)]) + header("/what-we-check/") + page_hero(
    tr, "What we check", "A full health check of your <span class=\"serif\">Meta tracking</span>",
    "We walk through your store like a real shopper (home page, product, cart, checkout) and record every event your store sends to Meta. Here's everything we look at.") + f'''
<section style="padding-top:24px"><div class="wrap">{CHECKS_HTML}</div></section>
<section class="alt">
  <div class="wrap report-grid">
    <div class="rv">
      <span class="chip"><i>✦</i>Your report</span>
      <h2>Clear answers, <span class="serif">not a wall of code</span></h2>
      <p class="lead">Every issue comes with what it means for your ads and how to fix it, written for store owners, not developers.</p>
      <p class="lead" style="margin-top:14px">Fix it yourself with our notes, or let us fix it for you.</p>
    </div>
    <div class="rv">{REPORT}</div>
  </div>
</section>
<section>
  <div class="wrap">
    <div class="center rv">
      <span class="chip"><i>⇄</i>Free vs Full Audit</span>
      <h2>What the free check covers, <span class="serif">and what it doesn't</span></h2>
      <p class="lead">Server-side events can't be seen from the outside. That's why the Full Audit adds a review inside your Meta Events Manager.</p>
    </div>
    {compare}
  </div>
</section>
<section style="padding-top:0"><div class="wrap">{links3("/what-we-check/")}</div></section>
{cta()}
''' + FOOTER
write("/what-we-check/", p)

# HOW IT WORKS
tr = [("/", "Home"), ("/how-it-works/", "How it works")]
howto = {"@type": "HowTo", "name": "How to check if your Meta Pixel and Conversions API work",
         "step": [{"@type": "HowToStep", "position": i + 1, "name": t, "text": d} for i, (t, d) in enumerate(STEPS)]}
p = head("How It Works: Free Meta Pixel & CAPI Tracking Check | PixelPulse",
         "How the PixelPulse tracking check works: send your store URL, we walk your store like a shopper, record every Meta event and email you a tracking score with every issue and how to fix it.",
         "/how-it-works/", [crumbs_schema(tr), howto]) + header("/how-it-works/") + page_hero(
    tr, "How it works", "From broken to <span class=\"serif\">trusted</span> in four steps",
    "No passwords, no app installs and no code. Here's exactly what happens after you request your free tracking check.") + f'''
<section style="padding-top:24px"><div class="wrap"><h2 class="center rv" style="font-size:clamp(24px,3vw,32px);margin-bottom:28px">The 4 steps</h2>{steps_html(STEPS)}</div></section>
<section class="alt">
  <div class="wrap prose rv">
    <h2 style="margin-top:0">What we need from you</h2>
    <p>For the free check, only your store URL and an email address. We look at public pages the same way any shopper would.</p>
    <p>For a Full Audit or a fix, you add Ads Marketers as a partner in your Meta Business account, so we can review Events Manager. You stay in control and can remove access at any time. We never ask for your passwords.</p>
    <h2>What we never do</h2>
    <ul>
      <li>We never place real orders on your store.</li>
      <li>We never change anything on your store or ad account without your written approval.</li>
      <li>We never share your store data with anyone else.</li>
    </ul>
  </div>
</section>
<section><div class="wrap">{links3("/how-it-works/")}</div></section>
{cta()}
''' + FOOTER
write("/how-it-works/", p)

# PRICING
tr = [("/", "Home"), ("/pricing/", "Pricing")]
price_faq = [FAQ[7], FAQ[6], FAQ[9]]
p = head("Pricing: Meta Pixel & CAPI Audit and Fix | PixelPulse",
         "PixelPulse pricing: free tracking check, $99 full Meta Pixel and Conversions API audit, $249–$399 done-for-you fix, and $29/month tracking monitoring.",
         "/pricing/", [crumbs_schema(tr), OFFERS, faq_schema(price_faq)]) + header("/pricing/") + page_hero(
    tr, "Pricing", "Start free. Pay only if <span class=\"serif\">you want it fixed.</span>",
    "Every plan starts with a free tracking check. Upgrade only if you want the full picture or want us to fix it for you.", center=True) + f'''
<section style="padding-top:8px"><div class="wrap">{prices_html()}</div></section>
<section class="alt">
  <div class="wrap">
    <div class="center rv"><span class="chip"><i>?</i>Pricing questions</span><h2>Before you <span class="serif">decide</span></h2></div>
    <div class="faq">{faq_html(price_faq)}</div>
  </div>
</section>
{AM_BAND.replace('style="padding-top:0"', '')}
{cta()}
''' + FOOTER
write("/pricing/", p)

# FAQ
tr = [("/", "Home"), ("/faq/", "FAQ")]
p = head("Meta Pixel & Conversions API FAQ | PixelPulse",
         "Answers to common Meta Pixel and Conversions API questions: duplicate purchase events, missing purchase value, event deduplication, Event Match Quality and how PixelPulse checks your store.",
         "/faq/", [crumbs_schema(tr), faq_schema(FAQ)]) + header("/faq/") + page_hero(
    tr, "FAQ", "Questions <span class=\"serif\">store owners</span> ask",
    "Straight answers about Meta Pixel, the Conversions API and how PixelPulse checks your tracking.", center=True) + f'''
<section style="padding-top:8px"><div class="wrap"><div class="faq">{faq_html(FAQ)}</div></div></section>
<section style="padding-top:0"><div class="wrap">{links3("/faq/")}</div></section>
{cta("Still unsure? <span class=\"serif\">Let us check.</span>")}
''' + FOOTER
write("/faq/", p)

# FREE CHECK
tr = [("/", "Home"), ("/free-check/", "Free check")]
p = head("Get a Free Meta Pixel & CAPI Tracking Check | PixelPulse",
         "Request a free Meta Pixel and Conversions API tracking check for your Shopify, WooCommerce or other store. Report with a tracking score emailed within 48 hours.",
         "/free-check/", [crumbs_schema(tr)]) + header("/free-check/") + f'''
<section class="hero" style="padding-top:48px">
  <div class="gridbg" aria-hidden="true"></div><div class="glow a" aria-hidden="true"></div>
  <div class="wrap hero-grid">
    <div>
      {crumbs_html(tr)}
      <span class="chip"><i>✦</i>Free tracking check</span>
      <h1>Find out what your pixel is <span class="serif">really</span> sending.</h1>
      <p class="lead">Tell us a little about your store. We'll walk through it like a shopper, record every event sent to Meta and email you a plain-English report within 48 hours.</p>
      <div class="ticks" style="flex-direction:column;gap:12px">
        <span>Tracking score out of 100</span>
        <span>Every issue explained, with how to fix it</span>
        <span>No passwords, no app installs</span>
        <span>No obligation to buy anything</span>
      </div>
    </div>
    {form(full=True)}
  </div>
</section>
''' + FOOTER
write("/free-check/", p)

# PRIVACY
tr = [("/", "Home"), ("/privacy/", "Privacy")]
p = head("Privacy Policy | PixelPulse by Ads Marketers",
         "How PixelPulse collects and uses information: first-party visit analytics without cookies or third-party trackers, and the details you send in the free check form.",
         "/privacy/", [crumbs_schema(tr)]) + header("") + page_hero(
    tr, "Privacy", "Privacy <span class=\"serif\">policy</span>", "Plain-English answers about what we collect, why, and what you can ask us to do with it. Last updated 15 December 2026.") + f'''
<section style="padding-top:8px"><div class="wrap prose">
<h2 style="margin-top:0">Who we are</h2>
<p>PixelPulse is a service of Ads Marketers, part of Ads Marketers Technologies. Contact us at <a href="mailto:shahparanrownak@gmail.com">shahparanrownak@gmail.com</a>.</p>
<h2>What we collect when you visit</h2>
<p>We use our own simple analytics, hosted on this website. We do not use Google Analytics, advertising pixels or third-party trackers on this site, and we do not set cookies for analytics. We record:</p>
<ul><li>The pages you view, how long you stay and how far you scroll</li><li>Buttons and links you click, and whether you start or send a form</li><li>The website or campaign that sent you here (referrer and UTM tags)</li><li>Your device type, browser, operating system, screen size, language and time zone</li><li>Your approximate country, looked up from your IP address. We do not store your IP address in our analytics.</li></ul>
<p>To recognise repeat visits we keep a random ID in your browser's local storage. If your browser sends a Global Privacy Control or Do Not Track signal, this ID is only kept until you close the tab.</p>
<h2>What we collect when you request a free check</h2>
<p>The store URL, email and answers you enter in the form, the page you sent it from, and your IP address and country. We use these only to prepare your report, contact you about it, and keep a record of our work for you.</p>
<h2>How we use and share it</h2>
<p>We use this information to run and improve PixelPulse and to reply to you. We do not sell it. We do not share it with anyone except the hosting and email providers that run this website.</p>
<h2>How long we keep it</h2>
<p>Visit analytics are kept for up to 12 months. Form requests are kept while we work with you and for our business records, unless you ask us to delete them.</p>
<h2>Your choices</h2>
<p>You can ask us to see, correct or delete your information at any time by emailing us. You can also clear your browser's site data to remove the random visit ID.</p>
</div></section>
''' + FOOTER
write("/privacy/", p)

print("built")
