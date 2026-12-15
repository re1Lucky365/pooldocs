import { validate, type PoolDoc, type Term, type Evidence } from './model.js'

const esc = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const md = (value: string) =>
  esc(value.replaceAll(/[\r\n]+/g, ' ')).replace(/([\\\x60*_[\]#|!])/g, '\\$1')
const where = (e: Evidence) =>
  e.file + '#L' + e.line + (e.end !== e.line ? '-L' + e.end : '') + ' · ' + e.symbol
const kind = (t: Term) => [t.primitive, t.kind, t.basis].filter(Boolean).join(' · ')
function related(t: Term) {
  switch (t.primitive) {
    case 'Noun':
      return { parent: t.parent }
    case 'Adjective':
      return { owner: t.owner, target: t.target }
    case 'Verb':
      return { actor: t.actor, object: t.object }
    case 'Condition':
      return { verb: t.verb }
  }
}
export function markdown(input: PoolDoc) {
  const d = validate(input)
  const lines = ['# ' + md(d.title), '', d.intro ? md(d.intro) : '', '']
  for (const s of d.sections) {
    lines.push('<a id="section-' + s.id + '"></a>', '## ' + md(s.title), '')
    if (s.summary) lines.push(md(s.summary), '')
    for (const t of s.terms) {
      lines.push(
        '<a id="term-' + t.id + '"></a>',
        md(t.statement),
        '',
        '_' + md(t.label) + ' · ' + kind(t) + '_',
        '',
      )
      for (const e of t.evidence ?? []) lines.push('- ' + md(where(e)))
      if (t.evidence?.length) lines.push('')
    }
    for (const check of s.checks ?? [])
      lines.push('**' + md(check.name) + '**', '', ...check.steps.map((step) => '- ' + md(step)), '')
  }
  return lines.join('\n')
}
const style = String.raw`
:root{color-scheme:light dark;--paper:light-dark(#fff,#171719);--soft:light-dark(#f7f7f8,#202024);--ink:light-dark(#201f23,#f3f2f3);--sub:light-dark(#5e5b63,#b8b6bf);--line:light-dark(#e6e4e7,#3b393e);--active:light-dark(#962454,#ffafd4);--focus:light-dark(#922c57,#9ce0ff);font:16px/1.62 system-ui,sans-serif;color:var(--ink);background:var(--paper)}
*{box-sizing:border-box}body{margin:0}main{display:grid;grid-template-columns:252px minmax(0,1fr);min-height:100vh;max-width:1260px;margin:auto}aside{position:sticky;top:0;height:100vh;overflow:auto;padding:44px 20px;border-right:1px solid var(--line)}
.brand{font-weight:700;display:flex;gap:10px;align-items:center;letter-spacing:-.4px}.brand i{display:block;width:19px;height:19px;border:4px solid #fa96c3;border-radius:50%;border-right-color:#90dafa;transform:rotate(28deg)}
article{max-width:830px;width:100%;margin-inline:auto;padding:60px clamp(22px,5vw,68px) 120px}h1,h2,h3,p{margin:0}h1{letter-spacing:-.045em;font-size:clamp(31px,4vw,42px);line-height:1.14}h2{font-size:23px;letter-spacing:-.03em;line-height:1.3}h3{font-size:16px}p{margin-top:12px}section{margin-top:38px;scroll-margin-top:30px}section+section{border-top:1px solid var(--line);padding-top:34px}
.intro{font-size:17px;color:var(--sub)}.summary{margin-bottom:18px;color:var(--sub)}.notice{font-size:13px;color:var(--sub);margin-top:18px}
a{color:var(--active);text-underline-offset:3px}input,button,select{font:inherit;background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:9px;padding:8px 10px;width:100%;font-size:14px}button,summary,select{cursor:pointer}button{padding:5px;border-color:transparent;color:var(--active);width:auto}button:hover{background:var(--soft)}input{margin:24px 0 8px}nav{margin-top:20px}nav a{font-size:14px;display:block;line-height:1.4;padding:9px 6px;text-decoration:none;color:var(--sub);border-radius:6px}nav a:hover,nav a[aria-current]{color:var(--ink);background:var(--soft)}:focus-visible{outline:2px solid var(--focus);outline-offset:3px}
summary{list-style:none;position:relative;line-height:1.7}summary::-webkit-details-marker{display:none}.fact{margin:12px 0;scroll-margin-top:36px}.fact summary::after{content:'+';color:var(--active);font-size:15px;font-weight:600;position:absolute;right:-18px;top:0}.fact[open] summary::after{opacity:1}
@media(hover:hover){.fact:not([open]) summary:not(:hover):not(:focus-visible)::after{opacity:0}}.fact[open] summary::after{content:'−'}.fact[open] summary,.fact summary:hover{color:var(--active)}.fact:target{border-left:3px solid #ff9eca;padding-left:14px}
.meta{background:var(--soft);padding:12px 16px;margin:8px 0;border-radius:10px;font-size:13.5px;color:var(--sub)}.meta strong{color:var(--ink)}.meta div+div{margin-top:4px}.meta code{font-size:12px}.checks{margin-top:16px;font-size:14px}.checks summary{font-weight:570;color:var(--sub)}.checks h3{margin-top:12px}.checks ul{padding-left:20px;margin-top:4px}#total{font-size:13px;color:var(--sub);margin:8px 0}input::placeholder{color:var(--sub);opacity:1}nav,article{overflow-wrap:anywhere}#empty{margin-top:30px}#reset{margin-top:6px}
@media(max-width:760px){main{display:block}aside{position:static;height:auto;padding:18px 22px 0;border:0}article{padding-top:26px}nav{display:flex;overflow:auto;margin-top:4px;gap:6px}nav a{flex:none;max-width:250px}input{margin-top:15px}.filters{display:grid;grid-template-columns:1fr auto;gap:12px;align-items:center}#reset{margin:0}}
@media print{aside,.notice{display:none}main{display:block}article{padding:0}.fact summary::after{content:none}}
`
const script = String.raw`
const all=(s)=>Array.from(document.querySelectorAll(s)),byId=(s)=>document.getElementById(s)
const q=byId('query'),type=byId('type')
function update(){
  const query=q.value.trim().toLowerCase()
  byId('reset').hidden=!(query||type.value)
  let count=0
  for(const section of all('section')){
    const title=section.querySelector('h2').textContent.toLowerCase()
    let visible=false
    for(const row of section.querySelectorAll('.fact')){
      row.hidden=!!(type.value&&row.dataset.type!==type.value)||!(title.includes(query)||row.textContent.toLowerCase().includes(query))
      if(!row.hidden){visible=true;count++}
    }
    section.hidden=!visible
    byId('nav-'+section.id).hidden=!visible
    const checks=section.querySelector('.checks')
    if(checks)checks.hidden=!!(query||type.value)
  }
  byId('empty').hidden=count>0
  byId('total').textContent=count+' '+(count===1?'statement':'statements')
}
function clearFilters(){q.value='';type.value='';update()}
function show(){
  const target=byId(location.hash.slice(1))
  if(!target)return
  if(target.classList.contains('fact')){clearFilters();target.open=true;target.scrollIntoView()}
  for(const link of all('nav a')){
    if(link.hash==='#'+target.closest('section')?.id)link.setAttribute('aria-current','location')
    else link.removeAttribute('aria-current')
  }
}
q.addEventListener('input',update)
type.addEventListener('change',update)
byId('reset').addEventListener('click',clearFilters)
window.addEventListener('hashchange',show)
update();show()
`
export function html(input: PoolDoc) {
  const d = validate(input)
  const terms = new Map(d.sections.flatMap((s) => s.terms.map((t) => [t.id, t] as const)))
  function fact(t: Term) {
    const links = Object.entries(related(t))
      .filter(([, id]) => id)
      .map(([rel, id]) => rel + ' · <a href="#term-' + id + '">' + esc(terms.get(id!)!.label) + '</a>')
    const sources = (t.evidence ?? []).map((e) => '<div><code>' + esc(where(e)) + '</code></div>')
    return (
      '<details class="fact" id="term-' +
      t.id +
      '" data-type="' +
      t.primitive +
      '"><summary>' +
      esc(t.statement) +
      '</summary><div class="meta"><div><strong>' +
      esc(t.label) +
      '</strong> · ' +
      kind(t) +
      '</div>' +
      (t.aliases?.length ? '<div>Also called ' + t.aliases.map(esc).join(', ') + '</div>' : '') +
      (links.length ? '<div>' + links.join(' · ') + '</div>' : '') +
      sources.join('') +
      '<div><a href="#term-' +
      t.id +
      '">Link to this statement</a></div></div></details>'
    )
  }
  const nav = d.sections
    .map(
      (s) => '<a id="nav-section-' + s.id + '" href="#section-' + s.id + '">' + esc(s.title) + '</a>',
    )
    .join('')
  const body = d.sections
    .map(
      (s) =>
        '<section id="section-' +
        s.id +
        '"><h2>' +
        esc(s.title) +
        '</h2>' +
        (s.summary ? '<p class="summary">' + esc(s.summary) + '</p>' : '') +
        s.terms.map(fact).join('') +
        (s.checks?.length
          ? '<details class="checks"><summary>Checks (' +
            s.checks.length +
            ')</summary>' +
            s.checks
              .map(
                (c) =>
                  '<h3>' +
                  esc(c.name) +
                  '</h3><ul>' +
                  c.steps.map((step) => '<li>' + esc(step) + '</li>').join('') +
                  '</ul>',
              )
              .join('') +
            '</details>'
          : '') +
        '</section>',
    )
    .join('')
  const title = esc(d.title)
  const notice = [...terms.values()].some((t) => t.basis === 'interpreted')
    ? 'Includes interpretations of code. Open a sentence for its sources.'
    : [...terms.values()].some((t) => t.evidence?.length)
      ? 'Open a sentence to see its meaning and sources.'
      : 'Open a sentence to see its meaning and related terms.'
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; script-src &#39;unsafe-inline&#39;"><title>' +
    title +
    '</title><style>' +
    style +
    '[hidden]{display:none!important}</style></head><body>' +
    '<main><aside><div class="brand"><i></i>Pool Docs</div><input type="search" id="query" aria-label="Search" placeholder="Search this document"><div class="filters"><select id="type" aria-label="Filter by grammar"><option value="">All statements</option>' +
    ['Noun', 'Adjective', 'Verb', 'Condition'].map((p) => '<option>' + p + '</option>').join('') +
    '</select><button id="reset">Clear filters</button></div><div id="total" aria-live="polite"></div><nav aria-label="Sections">' +
    nav +
    '</nav></aside>' +
    '<article><h1>' +
    title +
    '</h1>' +
    (d.intro ? '<p class="intro">' + esc(d.intro) + '</p>' : '') +
    '<p class="notice">' +
    notice +
    '</p><p id="empty" hidden>No statements match these filters.</p>' +
    body +
    '</article></main><script>' +
    script +
    '</script></body></html>\n'
  )
}
