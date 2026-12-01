/**
 * The committee screens' writes, each sent with a request id kept until the server answers (Rule H, ADR-08): a tap
 * retried after a lost connection carries the same id, so the server changes once; a new input gets a new id.
 */
import { RequestIdKeeper } from '../request-id';
import type { ServerAnswer } from '../server-answer';
import { ServerCall, ServerTransportError } from '../server-call';
import type { RequestId } from '../../../server/shared/request-id';

export class KeptWrites {
  private readonly keeper: RequestIdKeeper;

  constructor(
    private readonly server: ServerCall,
    createRequestId?: () => RequestId,
  ) {
    this.keeper = createRequestId === undefined ? new RequestIdKeeper() : new RequestIdKeeper(createRequestId);
  }

  async send(path: string, body: Readonly<Record<string, unknown>>, method: 'POST' | 'PUT' | 'PATCH' = 'POST'): Promise<ServerAnswer> {
    const requestId = this.keeper.idFor(JSON.stringify([method, path, body]));
    try {
      const answer = await this.server.write(path, requestId, body, method);
      this.keeper.settle();
      return answer;
    } catch (error) {
      // Only an answered "no" ends the request; a lost connection keeps the id for the retry.
      if (!(error instanceof ServerTransportError)) {
        this.keeper.settle();
      }
      throw error;
    }
  }
}
