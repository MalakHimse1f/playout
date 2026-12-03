// EARS: while a situation holds, when a trigger happens, the system shall ensure a result.
import { byConvention, choiceLines, closing, opening } from './shared.js';

const convention = byConvention(`### {{n}}. {{title}}

While {{givenClause}}, when {{whenClause}}, the system shall ensure that {{thenClause}}.
`);

export default `${opening}{{#scenarios}}
### {{n}}. {{title}}{{#system}} (system){{/system}}{{#standIn}} (for now){{/standIn}}

While {{givenClause}}, when {{whenClause}}, the system shall ensure that {{thenClause}}.

${choiceLines}{{#states}}
- If the {{state}} state occurs: {{text}}
{{/states}}

{{/scenarios}}
${convention}${closing}`;
