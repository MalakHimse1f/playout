// Given, When, Then.
import { byConvention, choiceLines, closing, opening } from './shared.js';

const convention = byConvention(`### {{n}}. {{title}}

~~~gherkin
Given {{givenClause}}
When {{whenClause}}
Then {{thenClause}}
~~~
`);

export default `${opening}{{#scenarios}}
### {{n}}. {{title}}{{#system}} (system){{/system}}{{#standIn}} (for now){{/standIn}}

~~~gherkin
Given {{givenClause}}
When {{whenClause}}
Then {{thenClause}}
~~~

${choiceLines}{{#states}}
- {{state}} state: {{text}}
{{/states}}

{{/scenarios}}
${convention}${closing}`;
