// A checklist: one box per scenario.
import { byConvention, closing, opening } from './shared.js';

const convention = byConvention(`- [ ] **{{title}}**
  - Situation: {{given}}
  - Trigger: {{when}}
  - Check: {{then}}`);

export default `${opening}{{#scenarios}}
- [ ] **{{title}}**{{#system}} (system){{/system}}{{#standIn}} (for now, {{fullName}} waits in {{words.slice}} {{nextSlice}}){{/standIn}}
  - Situation: {{given}}
  - Trigger: {{when}}
  - Check: {{then}}
{{#states}}
  - [ ] {{state}} state: {{text}}
{{/states}}
  - Chosen: {{choice}}, {{cost}}{{#by}}, by {{by}} on {{on}}{{/by}}. Set aside: {{setAside}}. Trade-off: {{tradeoff}}{{#note}} Note: {{note}}{{/note}}
{{/scenarios}}

${convention}${closing}`;
