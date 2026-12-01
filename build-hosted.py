"""Build the local tutor as same-origin assets for a strict Content-Security-Policy.

Usage: python3 build-hosted.py path/to/webroot/hanabi
"""
import argparse
import re
from pathlib import Path


# Every data attribute has one fixed handler in the external application script.
# Arguments such as slot numbers stay data, including after the board is redrawn.
STATIC_ACTIONS = {
    "autoPick()": "score-move",
    "selectMemoryMove()": "human-move",
    "turn(pending.a,pending.advice)": "confirm-move",
    "pending=null;render();document.getElementById('your-move')?.focus()": "cancel-preview",
    "propose(['play',sel])": "play-card",
    "propose(['discard',sel])": "discard-card",
    "document.getElementById('table-setup').open=true": "open-setup",
    "setStrategyMode(this.value);document.getElementById('strategy-options').open=true;document.getElementById('strategy-mode').focus()": "change-strategy",
    "selectClue(+this.value);document.getElementById('clue-recipient')?.focus()": "choose-recipient",
    "curtain=false;render()": "show-table",
    "deal()": "deal",
    "start()": "restart",
    "finish()": "finish",
    "humanOptions(+this.value)": "seat-count",
    "botLevel=this.value": "bot-strength",
    "changeRule(this)": "table-rule",
    "logSeat=+this.value;render()": "highlight-player",
    "onlyMine=this.checked;render()": "filter-history",
    "review=+this.value;render()": "review-turn",
    "reviewAgreement=this.value==='focus';render()": "review-agreement",
}


def once(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f"Expected one occurrence of {old!r}")
    return text.replace(old, new)


def hosted_events(script):
    used = {}
    dynamic = {
        "setReview('+i+')": ("jump-turn", 'data-turn="\'+i+\'"', "setReview(+this.dataset.turn)"),
        "sel='+i+';render();document.getElementById(this.id)?.focus({preventScroll:true})": (
            "select-card", 'data-slot="\'+i+\'"',
            "sel=+this.dataset.slot;render();document.getElementById(this.id)?.focus({preventScroll:true})",
        ),
        r"clueChoice=[\''+type+'\','+a[1]+','+a[2]+'];propose(clueChoice)": (
            "choose-clue", """data-type="'+type+'" data-value="'+a[1]+'" data-recipient="'+a[2]+'" """.strip(),
            "clueChoice=[this.dataset.type,+this.dataset.value,+this.dataset.recipient];propose(clueChoice)",
        ),
    }

    def attribute(match):
        event, source = match.groups()
        attribute_name = "data-" + event
        if source == "'+(rules.human?'selectMemoryMove()':'autoPick()')+'":
            return f"""{attribute_name}="'+(rules.human?'human-move':'score-move')+'" """
        if source in dynamic:
            action, arguments, body = dynamic[source]
            used[action] = body
            return f'{attribute_name}="{action}" {arguments}'
        body = source.replace(r"\'", "'")
        if body not in STATIC_ACTIONS:
            raise ValueError(f"Add an external handler for {event}: {source}")
        action = STATIC_ACTIONS[body]
        used[action] = body
        return f'{attribute_name}="{action}"'

    script = re.sub(r'\bon(click|change)="([^"]*)"', attribute, script)
    script = once(script, "el.getAttribute('onclick')||el.getAttribute('onchange')||el.textContent.trim()",
                  "[el.dataset.click||el.dataset.change||'',el.dataset.turn||'',"
                  "el.dataset.type||'',el.dataset.value||'',el.textContent.trim()].join('|')")
    actions = ",\n".join(f"  '{name}'(){{{body}}}" for name, body in sorted(used.items()))
    handlers = """
function connectControls(){
 const actions={
ACTIONS
 };
 for(const kind of ['click','change']){
  document.addEventListener(kind,event=>{
   const control=event.target.closest('[data-'+kind+']');
   if(!control||control.disabled)return;
   const run=actions[control.dataset[kind]];
   if(run)run.call(control)
  });
 }
}
""".replace("ACTIONS", actions)
    return script + handlers


def build(source, destination):
    if (destination / "index.html").resolve() == source.resolve():
        raise ValueError("Choose an output directory separate from the standalone source.")
    html = source.read_text()
    css = re.search(r"<style>(.*?)</style>", html, re.S).group(1)
    script = re.search(r"<script>(.*?)</script>", html, re.S).group(1)
    standalone_css, standalone_script = css, script

    # Retain the original worker's computation and prevent UI startup in workers.
    worker = re.search(r"new Blob\(\[source,`(onmessage=.*?)`\]", script, re.S).group(1)
    start = script.index(" const source=document.querySelector('script').textContent")
    end = script.index("const id=++job;", start)
    script = script[:start] + " worker=new Worker('./worker.js');" + script[end:]
    if not script.rstrip().endswith("start();"):
        raise ValueError("Missing standalone app entry point")
    script = script.rstrip()[:-len("start();")]

    # Encode the existing computed palette as CSS classes selected via data-tone.
    script = once(script, "return '--fill:'+fill+';--face:'+(light>.179?'#000':'#fff')",
                  "return fill.slice(1)+'-'+(light>.179?'dark':'light')")
    script, count = re.subn(r'''style="('\+shade\([^)]*\)\+')"''', r'data-tone="\1"', script)
    if count != 3:
        raise ValueError("Review all dynamic card, stack and legend colours")
    palette = sorted(set(re.findall(r"'(#[0-9a-fA-F]{6})'", script)))
    css += "\n" + "\n".join(f'[data-tone^="{color[1:]}-"]{{--fill:{color}}}' for color in palette)
    css += '\n[data-tone$="-dark"]{--face:#000}\n[data-tone$="-light"]{--face:#fff}\n'

    script = hosted_events(script)
    script += "\nif(typeof document!=='undefined'){connectControls();start()}\n"
    html = once(html, "<style>"+standalone_css+"</style>", '<link rel="stylesheet" href="./tutor.css">')
    html = once(html, "<script>"+standalone_script+"</script>", '<script defer src="./tutor.js"></script>')
    for tag in ("h1", "footer"):
        match = re.search('<'+tag+' style="([^"]*)">', html)
        if match:
            css += f"\n{tag}{{{match[1]}}}\n"
            html = once(html, match[0], '<'+tag+'>')
    for forbidden in (r'\bon\w+="', r'\bstyle="', r'eval\s*\(', r'new Function\(', r'new Blob\('):
        if re.search(forbidden, script+"\n"+html):
            raise ValueError(f"Unexpected executable or inline content: {forbidden}")

    destination.mkdir(parents=True, exist_ok=True)
    for name, contents in {
        "index.html": html, "tutor.css": css, "tutor.js": script,
        "worker.js": "'use strict';\nimportScripts('./tutor.js');\nself."+worker+";\n",
    }.items():
        (destination/name).write_text(contents)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    build(Path(__file__).resolve().with_name("index.html"), args.output)
