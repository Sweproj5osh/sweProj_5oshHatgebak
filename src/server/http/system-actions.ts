import type { SystemAction, SystemActions } from '../shared/system-action';
import { runAudited } from './audited-execution';
import type { UnitOfWorkResourcesFactory } from './unit-of-work-resources';

/** The entry point's answer to the SystemActions port: the audited unit of work, with `{ kind: 'system' }` as the actor. */
export function createSystemActions(resources: UnitOfWorkResourcesFactory): SystemActions {
  return {
    run: (action: SystemAction) =>
      runAudited(
        {
          operationName: action.operationName,
          actor: { kind: 'system' },
          requestId: action.requestId,
          input: action.input,
          redaction: undefined,
          run: ({ transaction, events }) => action.run(transaction, events),
        },
        resources,
      ),
  };
}
