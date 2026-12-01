// SPDX-License-Identifier: GPL-3.0-only
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');

const html = readFileSync(join(__dirname, 'index.html'), 'utf8');
const script = html.split('<script>')[1].split('</script>')[0];
const documentStub = { getElementById: () => ({}) };

Function('document', 'assert', script + `
const state = {p:0,h:[[0],[4,11,3,0],[2]],last:-1};
assert.equal(conventionSlot(['color',0,1],state),3);
assert.equal(conventionSlot(['rank',1,1],state),-1);
assert.equal(conventionSlot(['color',0,2],state),-1);
for (const mode of ['human','algorithm']){
 strategyMode=mode;
 for(players of [2,3,4,5]){
  rules=seatGuidelines(players);
  let seed=93421;
  Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  start();
  let turns=0;
  while(!over(s)){
   const action=chooseBot();
   assert(moves(s).some(legal=>legal.join()===action.join()));
   if(rules.human&&action[0]==='play')assert(playable(s,s.h[s.p][action[1]]));
   act(action);
   assert(++turns<150);
  }
 }
}
`)(documentStub, assert);
console.log('Passed play clues and complete games with 2–5 seats.');
