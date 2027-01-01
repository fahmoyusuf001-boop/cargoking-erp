import { SPARE_DELETE_WAITING } from "@/lib/spares-delete";

export function SpareDeleteRequest({
  entity,
  entityId,
  back,
  waiting,
  canRequest,
}: {
  entity: string;
  entityId: string;
  back: string;
  waiting: boolean;
  canRequest: boolean;
}) {
  if (waiting) return <p className="flash bad">{SPARE_DELETE_WAITING}</p>;
  if (!canRequest) return null;
  return (
    <form className="row" action="/api/spares" method="post">
      <input type="hidden" name="action" value="delete-request" />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="entity" value={entity} />
      <input type="hidden" name="entityId" value={entityId} />
      <label className="field">Delete reason
        <input name="reason" required placeholder="Why this record should be deleted" />
      </label>
      <button className="btn secondary" type="submit">Request delete</button>
    </form>
  );
}
