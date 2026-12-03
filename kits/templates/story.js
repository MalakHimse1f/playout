// A user story with its acceptance criteria.
import { byConvention, choiceLines, closing, opening } from './shared.js';

const convention = byConvention(`### {{n}}. {{title}}

As {{actor}}, I want this to hold: {{thenClause}}.

Acceptance criteria

- Situation: {{given}}
- Trigger: {{when}}
- Observable: {{then}}`);

export default `${opening}{{#scenarios}}
### {{n}}. {{title}}{{#system}} (system){{/system}}{{#standIn}} (for now){{/standIn}}

As {{actor}}, I want this to hold: {{thenClause}}.

Acceptance criteria

- Situation: {{given}}
- Trigger: {{when}}
- Observable: {{then}}
{{#states}}
- {{state}} state: {{text}}
{{/states}}

${choiceLines}
{{/scenarios}}
${convention}${closing}`;
