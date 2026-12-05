// Built-in extensions shared by the command line and the web server.
import { registerPolicyAdapter, registerReadyCheck } from '../core/record.js';
import { registerRenderExtension } from '../core/render.js';
import { registerPlaybookCore } from '../core/playbook-policy.js';
import { registerCapabilitiesServer } from './capabilities.js';
import { createKitsHttpPackage } from './component-kits.js';
import { registerEngineeringRefsServer } from './engineering-refs.js';
import { registerSmallChangesServer } from './gaps.js';
import { registerHttpPackage } from './http.js';
import { registerLayoutRequests } from './layout-requests.js';
import { registerLiveServer } from './live.js';
import { registerConceptsServer } from './concepts.js';
import { registerRefactorServer } from './refactor.js';
import { registerHandoffServer } from './handoff.js';
import { registerReportsServer } from './reports.js';
import { registerRepositoryServer } from './repository.js';
import { registerBacklogsServer } from './backlogs.js';
import { adoptHttpPackage } from './adopt.js';
import { createBacklogBuildsPackage } from './backlog-builds.js';
import { registerUpdatesServer } from './updates.js';
import { registerRefactorResearchServer } from './refactor-research.js';
import { submissionsHttpPackage } from './submissions.js';
import { registerExportHook } from './pipeline.js';
import { createPlaybookPackage, exportPlaybookOutputs } from './playbook.js';
import { registerProfilePackage } from './profile-http.js';

let registered = false;

export function registerBuiltInPackages() {
  if (registered) return;
  registerProfilePackage();
  registerPlaybookCore({ registerPolicyAdapter, registerReadyCheck, registerRenderExtension });
  registerHttpPackage(createPlaybookPackage());
  registerExportHook('playbook-outputs', exportPlaybookOutputs);
  registerHttpPackage(createKitsHttpPackage());
  registerEngineeringRefsServer();
  registerCapabilitiesServer();
  registerSmallChangesServer();
  registerLayoutRequests();
  registerReportsServer();
  registerRepositoryServer();
  registerBacklogsServer();
  registerHttpPackage(adoptHttpPackage);
  registerHttpPackage(createBacklogBuildsPackage());
  registerUpdatesServer();
  registerRefactorResearchServer();
  registerHttpPackage(submissionsHttpPackage);
  registerHandoffServer();
  registerLiveServer();
  registerConceptsServer();
  registerRefactorServer();
  registered = true;
}
