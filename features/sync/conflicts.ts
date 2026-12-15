import { ConflictRecord, ConflictScenario, genId } from "../../core/schemas";

export interface ReconcileInput {
  documentId: string;
  baseDoc?: any;
  localDoc: any;
  remoteDoc: any;
}

export interface ReconcileResult {
  mergedDoc: any;
  conflicts: ConflictRecord[];
  autoMergedCount: number;
  scenariosTriggered: Array<"A" | "B" | "C" | "D" | "E" | "F" | "G">;
}

function clone<T>(v: T): T {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(v);
    } catch {
      // Fallback
    }
  }
  return JSON.parse(JSON.stringify(v));
}

function stableEq(a: any, b: any): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function makeConflict(
  documentId: string,
  scenario: ConflictScenario,
  description: string,
  localVersion: any,
  remoteVersion: any,
  opts: { pageId?: string; elementId?: string; baseVersion?: any } = {},
): ConflictRecord {
  return {
    id: genId("cfl"),
    documentId,
    ...(opts.pageId ? { pageId: opts.pageId } : {}),
    ...(opts.elementId ? { elementId: opts.elementId } : {}),
    scenario,
    status: "open",
    description,
    localVersion: clone(localVersion),
    remoteVersion: clone(remoteVersion),
    ...(opts.baseVersion !== undefined ? { baseVersion: clone(opts.baseVersion) } : {}),
    createdAt: Date.now(),
  };
}

function mergeElement(
  documentId: string,
  pageId: string,
  baseEl: any | undefined,
  localEl: any | undefined,
  remoteEl: any | undefined,
): {
  merged?: any;
  autoMerged?: "B" | "C";
  conflict?: ConflictRecord;
} {
  if (localEl && !remoteEl) {
    // Scenario E: Remote deleted (or never had). If baseEl existed and local edited it -> Conflict E!
    const remoteDeleted =
      !!baseEl && !stableEq(baseEl, localEl);
    if (remoteDeleted) {
      return {
        merged: clone(localEl), // preserve edited branch cleanly
        conflict: makeConflict(
          documentId,
          "E",
          `对象 ${localEl.id} 在本端被编辑、在远端被删除，已保留编辑分支待确认`,
          localEl,
          { deleted: true, id: localEl.id },
          { pageId, elementId: localEl.id, baseVersion: baseEl },
        ),
      };
    }
    if (!baseEl) {
      return { merged: clone(localEl), autoMerged: "B" };
    }
    // Unchanged locally and deleted remotely
    return {};
  }

  if (!localEl && remoteEl) {
    const localDeleted =
      !!baseEl && !stableEq(baseEl, remoteEl);
    if (localDeleted) {
      return {
        merged: clone(remoteEl), // preserve edited branch cleanly
        conflict: makeConflict(
          documentId,
          "E",
          `对象 ${remoteEl.id} 在本端被删除、在远端被修改，已保留远端编辑分支`,
          { deleted: true, id: remoteEl.id },
          remoteEl,
          { pageId, elementId: remoteEl.id, baseVersion: baseEl },
        ),
      };
    }
    if (!baseEl) {
      return { merged: clone(remoteEl), autoMerged: "B" };
    }
    return {};
  }

  if (!localEl || !remoteEl) return {};
  if (stableEq(localEl, remoteEl)) return { merged: clone(localEl) };

  // Attribute-level 3-way merge
  const keys = new Set([
    ...Object.keys(localEl),
    ...Object.keys(remoteEl),
    ...Object.keys(baseEl || {}),
  ]);
  const out: any = clone(baseEl || localEl);
  const conflictingFields: string[] = [];

  for (const k of keys) {
    if (k === "version" || k === "updatedAt" || k === "versionNonce") continue;
    const lv = localEl[k];
    const rv = remoteEl[k];
    const bv = baseEl?.[k];
    if (stableEq(lv, rv)) {
      out[k] = clone(lv);
      continue;
    }
    if (baseEl && stableEq(lv, bv)) {
      out[k] = clone(rv);
      continue;
    }
    if (baseEl && stableEq(rv, bv)) {
      out[k] = clone(lv);
      continue;
    }
    conflictingFields.push(k);
  }

  if (!conflictingFields.length) {
    // Scenario C: independent style/position attributes changed cleanly!
    out.version = Math.max(Number(localEl.version || 1), Number(remoteEl.version || 1)) + 1;
    out.updatedAt = Date.now();
    return { merged: out, autoMerged: "C" };
  }

  const localLatex =
    localEl.customData?.mathObjectV2?.latex || localEl.customData?.excalimath_latex;
  const remoteLatex =
    remoteEl.customData?.mathObjectV2?.latex || remoteEl.customData?.excalimath_latex;
  const isFormulaConflict =
    !!(localLatex && remoteLatex && localLatex !== remoteLatex);

  return {
    merged: clone(localEl),
    conflict: makeConflict(
      documentId,
      isFormulaConflict ? "D" : "F",
      isFormulaConflict
        ? `同一公式 ${localEl.id} 在两台设备上同时修改（"${localLatex}" vs "${remoteLatex}"）`
        : `对象 ${localEl.id} 字段 (${conflictingFields.join(", ")}) 存在并行修改冲突`,
      localEl,
      remoteEl,
      { pageId, elementId: localEl.id, baseVersion: baseEl },
    ),
  };
}

export function reconcileDocumentVersions(input: ReconcileInput): ReconcileResult {
  const { documentId, baseDoc, localDoc, remoteDoc } = input;
  const conflicts: ConflictRecord[] = [];
  const scenarios = new Set<"A" | "B" | "C" | "D" | "E" | "F" | "G">();
  let autoMergedCount = 0;

  const basePages = new Map<string, any>(
    (baseDoc?.pages || []).map((p: any) => [p.id, p]),
  );
  const localPages = new Map<string, any>(
    (localDoc?.pages || []).map((p: any) => [p.id, p]),
  );
  const remotePages = new Map<string, any>(
    (remoteDoc?.pages || []).map((p: any) => [p.id, p]),
  );

  // Check page order divergence (Scenario G)
  const localOrder = (localDoc?.pages || []).map((p: any) => p.id);
  const remoteOrder = (remoteDoc?.pages || []).map((p: any) => p.id);
  const commonIds = localOrder.filter((id: string) => remotePages.has(id));
  const remoteCommon = remoteOrder.filter((id: string) => localPages.has(id));
  if (commonIds.length > 1 && !stableEq(commonIds, remoteCommon)) {
    scenarios.add("G");
    conflicts.push(
      makeConflict(
        documentId,
        "G",
        "两台设备对页面顺序进行了不同重排，已合并保留全部页面，可选择最终页序",
        { order: localOrder },
        { order: remoteOrder },
        { baseVersion: { order: (baseDoc?.pages || []).map((p: any) => p.id) } },
      ),
    );
  }

  // Deterministic union of page IDs (preserving local order then any remote additions)
  const mergedOrder: string[] = [];
  for (const id of localOrder) {
    if (!mergedOrder.includes(id)) mergedOrder.push(id);
  }
  for (const id of remoteOrder) {
    if (!mergedOrder.includes(id)) mergedOrder.push(id);
  }

  const mergedPages: any[] = [];
  for (const pid of mergedOrder) {
    const bp = basePages.get(pid);
    const lp = localPages.get(pid);
    const rp = remotePages.get(pid);

    if (lp && !rp) {
      if (bp && !stableEq(bp, lp)) {
        scenarios.add("E");
        conflicts.push(
          makeConflict(
            documentId,
            "E",
            `页面 ${pid} 在本地被编辑但在远端已删除，已保留编辑内容`,
            lp,
            { deleted: true, id: pid },
            { pageId: pid, baseVersion: bp },
          ),
        );
        mergedPages.push(clone(lp));
      } else if (!bp) {
        scenarios.add("A");
        autoMergedCount++;
        mergedPages.push(clone(lp));
      }
      continue;
    }

    if (!lp && rp) {
      if (bp && !stableEq(bp, rp)) {
        scenarios.add("E");
        conflicts.push(
          makeConflict(
            documentId,
            "E",
            `页面 ${pid} 在本地已删除但在远端被编辑，已保留远端编辑内容`,
            { deleted: true, id: pid },
            rp,
            { pageId: pid, baseVersion: bp },
          ),
        );
        mergedPages.push(clone(rp));
      } else if (!bp) {
        scenarios.add("A");
        autoMergedCount++;
        mergedPages.push(clone(rp));
      }
      continue;
    }

    if (lp && rp) {
      if (stableEq(lp, rp)) {
        mergedPages.push(clone(lp));
        continue;
      }
      if (bp && stableEq(lp, bp)) {
        scenarios.add("A");
        autoMergedCount++;
        mergedPages.push(clone(rp));
        continue;
      }
      if (bp && stableEq(rp, bp)) {
        scenarios.add("A");
        autoMergedCount++;
        mergedPages.push(clone(lp));
        continue;
      }

      // Both changed same page -> element-level reconciliation (Scenarios B, C, D, E, F)
      const baseEls = new Map<string, any>(
        (bp?.items || []).map((e: any) => [e.id, e]),
      );
      const localEls = new Map<string, any>(
        (lp.items || []).map((e: any) => [e.id, e]),
      );
      const remoteEls = new Map<string, any>(
        (rp.items || []).map((e: any) => [e.id, e]),
      );

      const elOrder: string[] = [];
      for (const e of lp.items || []) if (!elOrder.includes(e.id)) elOrder.push(e.id);
      for (const e of rp.items || []) if (!elOrder.includes(e.id)) elOrder.push(e.id);

      const mergedItems: any[] = [];
      for (const eid of elOrder) {
        const res = mergeElement(
          documentId,
          pid,
          baseEls.get(eid),
          localEls.get(eid),
          remoteEls.get(eid),
        );
        if (res.autoMerged) {
          scenarios.add(res.autoMerged);
          autoMergedCount++;
        }
        if (res.conflict) {
          if (res.conflict.scenario === "D" || res.conflict.scenario === "E" || res.conflict.scenario === "F") {
            scenarios.add(res.conflict.scenario);
          }
          conflicts.push(res.conflict);
        }
        if (res.merged) mergedItems.push(res.merged);
      }
      mergedPages.push({
        ...clone(lp),
        items: mergedItems,
        updatedAt: Math.max(Number(lp.updatedAt || 0), Number(rp.updatedAt || 0)),
      });
    }
  }

  return {
    mergedDoc: {
      ...clone(localDoc),
      pages: mergedPages,
      pageIds: mergedPages.map((p) => p.id),
      revision:
        Math.max(Number(localDoc.revision || 1), Number(remoteDoc.revision || 1)) +
        1,
      updatedAt: Date.now(),
    },
    conflicts,
    autoMergedCount,
    scenariosTriggered: [...scenarios],
  };
}

export function applyConflictResolution(
  doc: any,
  conflict: ConflictRecord,
  choice: "keep_local" | "keep_remote" | "keep_both" | "manual_merge",
  manualPayload?: any,
): any {
  const next = clone(doc);
  if (conflict.scenario === "G" && Array.isArray(next.pages)) {
    const chosenOrder =
      choice === "keep_remote"
        ? conflict.remoteVersion?.order
        : conflict.localVersion?.order;
    if (Array.isArray(chosenOrder)) {
      const map = new Map(next.pages.map((p: any) => [p.id, p]));
      const ordered = chosenOrder.map((id: string) => map.get(id)).filter(Boolean);
      for (const p of next.pages) {
        if (!ordered.some((o: any) => o.id === p.id)) ordered.push(p);
      }
      next.pages = ordered;
      next.pageIds = ordered.map((p: any) => p.id);
    }
    return next;
  }

  const pageIdx = Array.isArray(next.pages)
    ? next.pages.findIndex((p: any) => p.id === conflict.pageId)
    : -1;
  if (pageIdx < 0) return next;
  const page = next.pages[pageIdx];
  const items = [...(page.items || [])];
  const elIdx = items.findIndex((e: any) => e.id === conflict.elementId);

  if (choice === "keep_local") {
    if (conflict.localVersion?.deleted) {
      if (elIdx >= 0) items.splice(elIdx, 1);
    } else if (conflict.localVersion) {
      if (elIdx >= 0) items[elIdx] = clone(conflict.localVersion);
      else items.push(clone(conflict.localVersion));
    }
  } else if (choice === "keep_remote") {
    if (conflict.remoteVersion?.deleted) {
      if (elIdx >= 0) items.splice(elIdx, 1);
    } else if (conflict.remoteVersion) {
      const rv =
        conflict.remoteVersion.action && conflict.remoteVersion.payload?.patch
          ? { ...(items[elIdx] || {}), ...conflict.remoteVersion.payload.patch }
          : conflict.remoteVersion;
      if (elIdx >= 0) items[elIdx] = clone(rv);
      else items.push(clone(rv));
    }
  } else if (choice === "keep_both") {
    const localEl = !conflict.localVersion?.deleted ? clone(conflict.localVersion) : null;
    const remoteEl = !conflict.remoteVersion?.deleted ? clone(conflict.remoteVersion) : null;
    if (localEl && remoteEl) {
      const shiftedRemote = {
        ...remoteEl,
        id: genId(remoteEl.id || "copy"),
        y: Number(localEl.y || 0) + Number(localEl.height || 60) + 20,
      };
      if (elIdx >= 0) items[elIdx] = localEl;
      else items.push(localEl);
      items.push(shiftedRemote);
    } else if (localEl || remoteEl) {
      const survivor = localEl || remoteEl;
      if (elIdx >= 0) items[elIdx] = survivor;
      else items.push(survivor);
    }
  } else if (choice === "manual_merge" && manualPayload) {
    if (elIdx >= 0) {
      items[elIdx] = {
        ...items[elIdx],
        ...clone(manualPayload),
        version: Number(items[elIdx].version || 1) + 1,
        updatedAt: Date.now(),
      };
    } else {
      items.push(clone(manualPayload));
    }
  }

  next.pages[pageIdx] = { ...page, items, updatedAt: Date.now() };
  next.revision = Number(next.revision || 1) + 1;
  next.updatedAt = Date.now();
  return next;
}
