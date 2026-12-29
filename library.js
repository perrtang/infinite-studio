const SYNC_STATES = new Set(["pending", "syncing", "offline", "quota", "authorization-required", "conflict", "error"]);

function newestTimestamp(...values) {
  return values
    .map((value) => String(value || ""))
    .filter(Boolean)
    .sort((a, b) => b.localeCompare(a))[0] || "";
}

function syncJobCoveredByLink(job, link) {
  if (!job || !link) return false;
  const snapshotRevision = Number(job.snapshotRevision || job.board?.revision || 0);
  const snapshotUpdatedAt = String(job.snapshotUpdatedAt || job.board?.updatedAt || "");
  const syncedRevision = Number(link.syncedRevision || 0);
  const syncedUpdatedAt = String(link.syncedUpdatedAt || "");
  const hasSnapshotFingerprint = snapshotRevision > 0 || Boolean(snapshotUpdatedAt);
  const revisionCovered = snapshotRevision <= 0 || syncedRevision >= snapshotRevision;
  const timestampCovered = !snapshotUpdatedAt || Boolean(syncedUpdatedAt && syncedUpdatedAt >= snapshotUpdatedAt);
  return hasSnapshotFingerprint && revisionCovered && timestampCovered;
}

export function moodboardLibraryStatus(item) {
  if (item.syncJob && SYNC_STATES.has(item.syncJob.state) && !syncJobCoveredByLink(item.syncJob, item.link)) {
    return item.syncJob.state;
  }
  if (item.local && item.remote) {
    const linkedVersion = String(item.link?.version || "");
    const remoteVersion = String(item.remote?.version || "");
    if (!item.remote.id || item.link?.fileId !== item.remote.id || !linkedVersion || !remoteVersion) return "unverified";
    if (linkedVersion !== remoteVersion) return "needs-review";
    const localRevision = Number(item.local?.revision ?? item.local?.board?.revision ?? 0);
    const syncedRevision = Number(item.link?.syncedRevision ?? 0);
    const localUpdatedAt = String(item.local?.updatedAt || item.local?.board?.updatedAt || "");
    const syncedUpdatedAt = String(item.link?.syncedUpdatedAt || "");
    if (!syncedUpdatedAt || !localUpdatedAt || item.link.syncedRevision == null) return "unverified";
    if (localRevision !== syncedRevision || localUpdatedAt !== syncedUpdatedAt) return "local-changed";
    return "synced";
  }
  if (item.local && item.linkedFileId) return "linked";
  if (item.local) return "local-only";
  return "remote-only";
}

export function mergeMoodboardLibrary({ localBoards = [], remoteFiles = [], syncJobs = [], links = {} } = {}) {
  const items = new Map();
  const jobsByBoard = new Map(syncJobs.map((job) => [job.boardId || job.id, job]));

  for (const local of localBoards) {
    const boardId = String(local?.id || local?.board?.id || "");
    if (!boardId) continue;
    const link = links?.[boardId] || null;
    items.set(boardId, {
      key: `board:${boardId}`,
      boardId,
      name: String(local.name || local.board?.name || "未命名 Infinite Studio"),
      local,
      remote: null,
      syncJob: jobsByBoard.get(boardId) || null,
      link,
      linkedFileId: String(link?.fileId || ""),
      updatedAt: newestTimestamp(local.updatedAt, local.savedAt),
    });
  }

  // A copied file can retain the original board ID. Prefer the actual Drive
  // binding and keep additional files addressable without rebinding that ID.
  const bindings = new Map(Object.entries(links).filter(([, link]) => link?.fileId).map(([id, link]) => [link.fileId, id]));
  const seen = new Set();
  for (const remote of remoteFiles) {
    if (!remote?.id || seen.has(remote.id)) continue;
    seen.add(remote.id);
    const boardId = String(bindings.get(remote.id) || remote.boardId || "");
    const boundId = links[boardId]?.fileId;
    const copyOnly = Boolean(boardId && (items.get(boardId)?.remote || (boundId && boundId !== remote.id)));
    const key = boardId && !copyOnly ? boardId : `remote:${remote.id}`;
    const existing = items.get(key);
    const name = String(existing?.name || remote.name || "未命名 Infinite Studio").replace(/\.(?:studio|moodboard)$/i, "");
    items.set(key, {
      key: boardId && !copyOnly ? `board:${boardId}` : `remote:${remote.id}`,
      copyOnly,
      boardId: copyOnly ? "" : boardId,
      name,
      local: existing?.local || null,
      remote,
      syncJob: copyOnly ? null : jobsByBoard.get(boardId) || null,
      link: copyOnly ? null : links[boardId] || null,
      linkedFileId: String(remote.id || existing?.linkedFileId || ""),
      updatedAt: newestTimestamp(existing?.updatedAt, remote.modifiedTime, remote.createdTime),
    });
  }

  for (const job of syncJobs) {
    const boardId = String(job?.boardId || job?.id || "");
    if (!boardId || items.has(boardId)) continue;
    items.set(boardId, {
      key: `board:${boardId}`,
      boardId,
      name: String(job.name || job.board?.name || "未命名 Infinite Studio"),
      local: null,
      remote: null,
      syncJob: job,
      link: links?.[boardId] || null,
      linkedFileId: String(job.fileId || links?.[boardId]?.fileId || ""),
      updatedAt: newestTimestamp(job.updatedAt, job.snapshotUpdatedAt, job.board?.updatedAt),
    });
  }

  return [...items.values()]
    .map((item) => ({ ...item, status: moodboardLibraryStatus(item) }))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || a.name.localeCompare(b.name));
}
