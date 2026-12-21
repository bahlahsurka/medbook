// components/visualization/VisualLearningPanel.js
//
// The one integration point into DetailView.js — a self-contained
// "select type → generate → cache → render" panel covering all six Visual
// Learning types (Mind Map, Knowledge Network, Clinical Flowchart,
// Mechanism Diagram, Comparison Map, Visual Summary). Each type's own
// renderer (and everything IT imports — @xyflow/react, ELK, etc.) is
// pulled in via React.lazy below, one entry per type, so only the renderer
// for whichever type is actually being VIEWED ever reaches the browser —
// selecting a different tab or generating a different type loads its own
// chunk independently, never all six at once.
//
// Deliberately makes NO request on mount, and switching the selected type
// alone never triggers a request either — see `stateByType` below. The
// only things that ever trigger a network call are the explicit Generate/
// Regenerate buttons (per type) and the explicit Recommend button.
// Exceptions (table reads only, never a generation): every mode reads the
// entry's already-saved rows on mount, so saved diagrams show straight away.
import { useState, useRef, useEffect, lazy, Suspense, useCallback, useMemo } from 'react';
import { useTheme, SPACE, RADIUS, FONT, elevation } from '../../lib/theme';
import { IconSparkle, IconNetwork, IconEdit, IconRepeat, IconCheck, IconChevronDown, IconMoreVertical } from '../../lib/icons';
import { VISUALIZATION_TYPES, TYPE_BY_KEY, RENDERER_BY_TYPE } from './rendererRegistry';
import VisualizationService, { VisualizationServiceError } from '../../services/visualization';
import { cloneDiagram } from './graphDiagramEdits';
import useSavedVisualizationTypes from './useSavedVisualizationTypes';
import { contentHashHex } from '../../lib/contentHash';

// One metadata entry per supported type — the format dropdown and the
// Generate button's label all read from this instead
// of hardcoding "Mind Map" the way this panel did before Phase 3's other
// five types existed. Keep in sync with visualizationRegistry.js's own
// SUPPORTED_VIZ_TYPES (that file is server-only, so this is a deliberate,
// small, client-side duplication of the six keys — not worth importing a
// server module into the bundle just to avoid repeating six strings).
// `family` picks which Phase 4 editing UI a type gets: the four graph-
// shaped types edit in place inside their own existing Renderer (passed
// `editable`+`onDraftChange`); the other two swap in a dedicated
// purpose-built editor component instead of a graph editor.
// The six formats and their renderers live in rendererRegistry.js (shared
// with the review card's on-card diagram).

// Phase 4: the two non-graph types get their own dedicated editor
// component instead of reusing their Renderer with an `editable` prop —
// see ComparisonMapEditor.js/VisualSummaryEditor.js's own headers for why
// (a grid/card-list editor is a genuinely different UI, not a graph
// canvas in disguise). The four graph types don't appear here at all —
// their existing Renderer handles both modes itself.
const EDITOR_BY_TYPE = {
  comparison_map: lazy(() => import('./ComparisonMapEditor')),
  visual_summary: lazy(() => import('./VisualSummaryEditor')),
};

// `editMode`/`draft`/`isDirty`/`saveStatus`/`saveError`/`confirmAction`
// are the Phase 4 additions — everything else is unchanged from Phase 3.
// `draft` lives ONLY in this component's React state until an explicit
// Save Changes click; nothing here ever persists a drag, a keystroke, or
// any other intermediate edit on its own.
const EMPTY_TYPE_STATE = {
  status: 'idle', result: null, error: '', errorKind: '', startedAt: 0,
  editMode: false, draft: null, isDirty: false,
  saveStatus: 'idle', saveError: '', confirmAction: null,
};

// mode="saved": seeds per-type state from already-saved rows so the normal
// loaded-diagram rendering path is reused unchanged.
function stateFromSaved(list) {
  const out = {};
  for (const v of list || []) {
    if (TYPE_BY_KEY[v.vizType]) out[v.vizType] = { ...EMPTY_TYPE_STATE, status: 'loaded', result: { cached: true, visualization: v } };
  }
  return out;
}
function firstSavedType(list) {
  return VISUALIZATION_TYPES.find(({ key }) => (list || []).some(v => v.vizType === key))?.key || 'mind_map';
}

function fmtSavedDate(iso) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); } catch { return ''; }
}

function RendererFallback({ t }) {
  return (
    <div style={{ height: 320, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
      border: `1px solid ${t.border}`, borderRadius: RADIUS.lg, background: t.surface2,
      color: t.text4, fontSize: FONT.size.xs, fontFamily: 'Inter,sans-serif', animation: 'medbook-scrim-in 200ms ease' }}>
      <span style={{ display: 'inline-block', width: 14, height: 14, border: `2px solid ${t.border}`,
        borderTop: `2px solid ${t.text3}`, borderRadius: RADIUS.circle, animation: 'medbook-spin .7s linear infinite' }} />
      Loading diagram…
    </div>
  );
}

/**
 * @param {{entryId: string}} props — the one thing this needs from
 *   DetailView; it fetches/generates everything else itself through
 *   VisualizationService, exactly the way AISections.js's caller
 *   (DetailView's own runAnalyze) owns the AI Analysis request instead of
 *   AISections.js making it.
 */
function VisualLearningPanelContent({ entryId, mode = 'full', notes, collapsible = false, onHasDiagramChange, onGenerated }) {
  const { t } = useTheme();
  // mode="saved": read-only view of already-saved diagrams.
  // Loads them once via VisualizationService.listSaved (a plain RLS-scoped
  // table read, never /api/visualize, so never Groq) and hides every
  // generate/regenerate/recommend/edit control.
  const savedOnly = mode === 'saved';
  // mode="review" (review screens' drawer): saved diagrams plus Generate,
  // Suggest format and Regenerate — no editing, deleting or restoring,
  // which stay on the entry page. No card chrome: the drawer has its own.
  const inReview = mode === 'review';
  const canManage = !savedOnly && !inReview;
  const bare = savedOnly || inReview;
  // Both modes show the entry's saved diagrams straight away (a read-only
  // table read — never Groq): saved diagrams belong to the entry and stay
  // until the user deletes them.
  const [initialSaved] = useState(() => VisualizationService.peekSaved(entryId));
  const [savedStatus, setSavedStatus] = useState(() => (initialSaved ? 'loaded' : 'loading'));
  const [savedError, setSavedError] = useState('');
  const [staleByType, setStaleByType] = useState({});
  const [selectedType, setSelectedType] = useState(() => (initialSaved ? firstSavedType(initialSaved) : 'mind_map'));

  // Independent per-type state — each of the six types has its own
  // status/result/error, so switching tabs is purely a client-side view
  // change (never triggers or interrupts a request), and a result already
  // fetched this session for one type stays visible when you switch back
  // to it, with zero extra network call. Server-side caching (per
  // entry_id + viz_type row) is the other half of "independent caching
  // behavior per type" — this is the client-side half of that guarantee.
  const [stateByType, setStateByType] = useState(() => (initialSaved ? stateFromSaved(initialSaved) : {}));
  const savedTypes = useSavedVisualizationTypes(entryId);

  useEffect(() => {
    if (savedStatus !== 'loading') return undefined;
    let cancelled = false;
    VisualizationService.listSaved(entryId).then(list => {
      if (cancelled) return;
      if (savedOnly) {
        setStateByType(stateFromSaved(list));
        setSelectedType(firstSavedType(list));
      } else {
        // Never clobber a type the user already started generating/loading.
        setStateByType(prev => {
          const next = { ...stateFromSaved(list) };
          for (const [k, st] of Object.entries(prev)) if (st.status !== 'idle') next[k] = st;
          return next;
        });
        if (list.length) {
          setSelectedType(prev => (list.some(v => v.vizType === prev) || VisualizationService.pendingGenerations(entryId).some(g => g.vizType === prev)
            ? prev : firstSavedType(list)));
        }
      }
      setSavedStatus('loaded');
    }, e => {
      if (cancelled) return;
      setSavedError(e instanceof VisualizationServiceError ? e.message : 'Could not load saved visualizations.');
      setSavedStatus('error');
    });
    return () => { cancelled = true; };
  }, [savedOnly, savedStatus, entryId]);
  const getTypeState = useCallback((key) => stateByType[key] || EMPTY_TYPE_STATE, [stateByType]);
  const updateTypeState = useCallback((key, patch) => {
    setStateByType(prev => ({ ...prev, [key]: { ...(prev[key] || EMPTY_TYPE_STATE), ...patch } }));
  }, []);

  const [recommendState, setRecommendState] = useState({ status: 'idle', recommended: [], rationale: '', error: '' });
  const recommendInFlight = useRef(false);

  // Same debounce reasoning as DetailView.js's analyzeInFlight — a Set of
  // in-flight type keys (not state), so a second fast click on the SAME
  // type is dropped synchronously, while a different type can still start
  // its own independent request (both are legitimate explicit user
  // actions, and the server already dedups each on its own entry+type row).
  const requestInFlight = useRef(new Set());

  // "Immediate loading feedback and meaningful progress states" — ticks
  // once a second whenever ANY type is loading, forcing a re-render so
  // each loading button can compute its own elapsed time from its own
  // `startedAt`. Harmless if every in-flight generation finishes before
  // the first tick.
  const anyLoading = useMemo(() => Object.values(stateByType).some(s => s.status === 'loading'), [stateByType]);
  const [, forceTick] = useState(0);
  useEffect(() => {
    if (!anyLoading) return;
    const id = setInterval(() => forceTick(n => n + 1), 1000);
    return () => clearInterval(id);
  }, [anyLoading]);

  const mountedRef = useRef(false);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const onGeneratedRef = useRef(onGenerated);
  onGeneratedRef.current = onGenerated;

  // Shows a generation's progress and result. The request itself lives in
  // VisualizationService, so it carries on (and saves) if this panel closes.
  const follow = useCallback(async (key, start) => {
    if (requestInFlight.current.has(key)) return;
    requestInFlight.current.add(key);
    const pending = VisualizationService.pendingGenerations(entryId).find(g => g.vizType === key);
    updateTypeState(key, { status: 'loading', error: '', errorKind: '', startedAt: pending?.startedAt || Date.now() });
    try {
      const res = await (pending ? pending.promise : start());
      updateTypeState(key, { status: 'loaded', result: res });
      if (mountedRef.current) onGeneratedRef.current?.(key);
    } catch (e) {
      const message = e instanceof VisualizationServiceError ? e.message : 'Something went wrong generating this diagram.';
      updateTypeState(key, { status: 'error', error: message, errorKind: e instanceof VisualizationServiceError ? e.kind : '' });
    } finally {
      requestInFlight.current.delete(key);
    }
  }, [entryId, updateTypeState]);
  const run = useCallback((key, regenerate) => follow(key, () => VisualizationService.generate(key, entryId, { regenerate })), [follow, entryId]);

  // Re-opened while a generation started earlier is still running: show it.
  useEffect(() => {
    if (savedOnly) return;
    const pending = VisualizationService.pendingGenerations(entryId);
    if (!pending.length) return;
    setSelectedType(pending[0].vizType);
    pending.forEach(g => follow(g.vizType));
  }, [savedOnly, entryId, follow]);

  const runRecommend = useCallback(async () => {
    if (recommendInFlight.current) return;
    recommendInFlight.current = true;
    setRecommendState({ status: 'loading', recommended: [], rationale: '', error: '' });
    try {
      const res = await VisualizationService.recommend(entryId);
      setRecommendState({ status: 'loaded', recommended: res.recommended || [], rationale: res.rationale || '', error: '' });
    } catch (e) {
      const message = e instanceof VisualizationServiceError ? e.message : 'Could not get a recommendation right now.';
      setRecommendState({ status: 'error', recommended: [], rationale: '', error: message });
    } finally {
      recommendInFlight.current = false;
    }
  }, [entryId]);

  // ---- Phase 4: editing. `draft` is a deep clone of whatever's currently
  // displayed — mutated locally by the renderer/editor's own onDraftChange
  // calls, never touching `result` (and therefore the server) until Save
  // Changes succeeds. ----
  const startEdit = useCallback((key) => {
    const typeState = getTypeState(key);
    const sourceDiagram = typeState.result?.visualization?.graphData;
    updateTypeState(key, { editMode: true, draft: cloneDiagram(sourceDiagram), isDirty: false, saveStatus: 'idle', saveError: '', confirmAction: null });
  }, [getTypeState, updateTypeState]);

  const changeDraft = useCallback((key, nextDraft) => {
    updateTypeState(key, { draft: nextDraft, isDirty: true });
  }, [updateTypeState]);

  const performDiscard = useCallback((key) => {
    updateTypeState(key, { editMode: false, draft: null, isDirty: false, saveStatus: 'idle', saveError: '', confirmAction: null });
  }, [updateTypeState]);

  const requestDiscard = useCallback((key) => {
    const typeState = getTypeState(key);
    if (!typeState.isDirty) { performDiscard(key); return; } // nothing to lose — no confirmation needed
    updateTypeState(key, { confirmAction: 'discard' });
  }, [getTypeState, performDiscard, updateTypeState]);

  const saveInFlight = useRef(new Set());
  const performSave = useCallback(async (key) => {
    if (saveInFlight.current.has(key)) return;
    const typeState = getTypeState(key);
    saveInFlight.current.add(key);
    updateTypeState(key, { saveStatus: 'saving', saveError: '' });
    try {
      const res = await VisualizationService.saveEdit(key, entryId, typeState.draft, { baseUpdatedAt: typeState.result?.visualization?.updatedAt });
      updateTypeState(key, {
        result: { ...typeState.result, visualization: res.visualization },
        editMode: false, draft: null, isDirty: false, saveStatus: 'saved', saveError: '', confirmAction: null,
      });
    } catch (e) {
      // The draft is left exactly as it was — a failed save must never
      // lose the user's in-memory edits.
      const message = e instanceof VisualizationServiceError ? e.message : 'Something went wrong saving your changes.';
      updateTypeState(key, { saveStatus: 'error', saveError: message });
    } finally {
      saveInFlight.current.delete(key);
    }
  }, [entryId, getTypeState, updateTypeState]);

  const restoreInFlight = useRef(new Set());
  const performRestore = useCallback(async (key) => {
    if (restoreInFlight.current.has(key)) return;
    const typeState = getTypeState(key);
    restoreInFlight.current.add(key);
    updateTypeState(key, { saveStatus: 'saving', saveError: '' });
    try {
      // Never calls Groq — see api/visualize-edit.mjs's own header.
      const res = await VisualizationService.restoreOriginal(key, entryId, { baseUpdatedAt: typeState.result?.visualization?.updatedAt });
      updateTypeState(key, {
        result: { ...typeState.result, visualization: res.visualization },
        editMode: false, draft: null, isDirty: false, saveStatus: 'saved', saveError: '', confirmAction: null,
      });
    } catch (e) {
      const message = e instanceof VisualizationServiceError ? e.message : 'Something went wrong restoring the original.';
      updateTypeState(key, { saveStatus: 'error', saveError: message });
    } finally {
      restoreInFlight.current.delete(key);
    }
  }, [entryId, getTypeState, updateTypeState]);

  const requestRestore = useCallback((key) => {
    updateTypeState(key, { confirmAction: 'restore' }); // always confirm — restoring discards the saved edited version outright
  }, [updateTypeState]);

  const cancelConfirm = useCallback((key) => updateTypeState(key, { confirmAction: null }), [updateTypeState]);

  // Delete — permanently removes this saved diagram from the entry (the
  // only way a saved diagram goes away). Always confirmed first.
  const deleteInFlight = useRef(new Set());
  const performDelete = useCallback(async (key) => {
    if (deleteInFlight.current.has(key)) return;
    deleteInFlight.current.add(key);
    updateTypeState(key, { saveStatus: 'saving', saveError: '' });
    try {
      await VisualizationService.deleteSaved(key, entryId);
      setStateByType(prev => ({ ...prev, [key]: EMPTY_TYPE_STATE }));
      setStaleByType(prev => ({ ...prev, [key]: false }));
    } catch (e) {
      const message = e instanceof VisualizationServiceError ? e.message : 'Something went wrong deleting this diagram.';
      updateTypeState(key, { saveStatus: 'error', saveError: message, confirmAction: null });
    } finally {
      deleteInFlight.current.delete(key);
    }
  }, [entryId, updateTypeState]);
  const requestDelete = useCallback((key) => updateTypeState(key, { confirmAction: 'delete' }), [updateTypeState]);

  // Regenerating replaces the saved diagram — confirm first if the user edited it.
  const requestRegenerate = useCallback((key) => {
    if (getTypeState(key).result?.visualization?.isEdited) updateTypeState(key, { confirmAction: 'regenerate' });
    else run(key, true);
  }, [getTypeState, updateTypeState, run]);

  // Diagrams read from the table (both modes) carry no server `stale` flag:
  // compare each one's source hash with the current Review (client-side
  // sha256, no request) to flag possibly outdated ones.
  useEffect(() => {
    if (notes == null || savedStatus !== 'loaded') return undefined;
    let cancelled = false;
    const loaded = Object.entries(stateByType).filter(([, st]) => st.result?.visualization?.sourceContentHash);
    Promise.all(loaded.map(async ([key, st]) => {
      const v = st.result.visualization;
      const hash = await contentHashHex(notes, v.extraContext);
      return [key, !!hash && hash !== v.sourceContentHash];
    })).then(pairs => { if (!cancelled) setStaleByType(Object.fromEntries(pairs)); }, () => {});
    return () => { cancelled = true; };
    // stateByType is only populated once, when the saved rows load.
  }, [notes, savedStatus]);

  const current = getTypeState(selectedType);
  const currentMeta = TYPE_BY_KEY[selectedType];
  const Renderer = RENDERER_BY_TYPE[selectedType];
  const Editor = EDITOR_BY_TYPE[selectedType];
  const elapsedSec = current.status === 'loading' ? Math.max(0, Math.floor((Date.now() - current.startedAt) / 1000)) : 0;
  const isBusy = current.saveStatus === 'saving';
  // A fresh /api/visualize response says itself whether it is stale; a row
  // read straight from the table falls back to the client-side hash check.
  const isStale = typeof current.result?.stale === 'boolean' ? current.result.stale : !!staleByType[selectedType];
  const visibleTypes = savedOnly ? VISUALIZATION_TYPES.filter(({ key }) => stateByType[key]?.status === 'loaded') : VISUALIZATION_TYPES;
  const isSavedType = (key) => !!stateByType[key]?.result?.visualization || !!savedTypes?.includes(key);

  // Tells the entry page whether this entry has any diagram, so on wide
  // screens it can move this panel to the full-width slot above the notes.
  // Counts a diagram that is being regenerated too, so it doesn't jump.
  const hasDiagram = useMemo(() => Object.values(stateByType).some(st => !!st.result?.visualization), [stateByType]);
  useEffect(() => { if (!savedOnly) onHasDiagramChange?.(hasDiagram); }, [savedOnly, hasDiagram, onHasDiagramChange]);

  // Collapse is per visit only: every time the entry opens it starts expanded.
  const [collapsed, setCollapsed] = useState(false);
  const canCollapse = collapsible && hasDiagram;

  if (inReview && savedStatus !== 'loaded' && !Object.values(stateByType).some(st => st.status === 'loading')) {
    return <SavedModeState t={t} status={savedStatus} error={savedError}
      onRetry={() => { setSavedError(''); setSavedStatus('loading'); }} />;
  }
  if (savedOnly && (savedStatus !== 'loaded' || visibleTypes.length === 0)) {
    return <SavedModeState t={t} status={savedStatus} error={savedError}
      onRetry={() => { setSavedError(''); setSavedStatus('loading'); }} />;
  }

  const loaded = current.status === 'loaded' && current.result;
  const savedAt = fmtSavedDate(current.result?.visualization?.updatedAt);
  const typeSelect = (
    <TypeSelect t={t} value={selectedType} onChange={setSelectedType}
      options={visibleTypes} isSaved={savedOnly ? null : isSavedType} />
  );

  const moreItems = [];
  if (loaded && canManage && !current.editMode && current.result.visualization?.isEdited) {
    moreItems.push({ label: '⟲ Restore original AI version', onClick: () => requestRestore(selectedType) });
  }
  if (loaded && canManage && !current.editMode) {
    moreItems.push({ label: `🗑 Delete ${currentMeta.label}`, danger: true, onClick: () => requestDelete(selectedType) });
  }

  return (
    <div className={bare ? 'mb-vl' : 'mb-detail-card mb-vl'} data-testid={bare ? undefined : 'visual-learning-panel'}
      style={bare ? undefined : { background: t.surface, border: `1px solid ${t.border}`,
        borderRadius: RADIUS.lg, boxShadow: elevation(t, 'sm') }}>
      <style>{`
        .mb-vl-tab, .mb-vl-opt, .mb-vl-ghost { transition: background ${'160ms'} ease, color 160ms ease, border-color 160ms ease; }
        .mb-vl-tab:hover { border-color: ${t.borderStrong} !important; }
        .mb-vl-opt:hover, .mb-vl-opt:focus-visible { background: ${t.surface2} !important; outline: none; }
        .mb-vl-ghost:hover:not(:disabled) { background: ${t.surface2} !important; color: ${t.text} !important; }
        @media (pointer: coarse) { .mb-vl-tab, .mb-vl-ghost { min-height: 44px; min-width: 44px; } }
        /* Narrow phones: status and actions stay on one line, actions as icons. */
        @media (max-width: 430px) { .mb-vl-lbl { display: none; } }
        /* Phones: the diagram runs edge to edge of the card, like a page you can pan. */
        @media (max-width: 559px) {
          .mb-detail-card.mb-vl .mb-vl-stage { margin: 0 -20px -18px; }
          .mb-detail-card.mb-vl .mb-vl-stage .mb-viz:not([data-mb-viz-fullscreen]) { border-radius: 0 0 ${RADIUS.lg}px ${RADIUS.lg}px !important; border-left: 0 !important; border-right: 0 !important; border-bottom: 0 !important; }
        }
      `}</style>

      {!bare && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: collapsed && canCollapse ? 0 : SPACE.lg }}>
          <div style={{ fontSize: FONT.size.xs, color: t.text3, letterSpacing: .8, fontWeight: FONT.weight.bold,
            textTransform: 'uppercase', flex: 1, display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconNetwork size={15} style={{ color: t.text3, flexShrink: 0 }} /> Visual Learning
            {collapsed && canCollapse && loaded && (
              <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: FONT.weight.semibold, color: t.text2, fontSize: FONT.size.base }}>
                · {currentMeta.label}
              </span>
            )}
          </div>
          {canCollapse && (
            <button onClick={() => setCollapsed(c => !c)} aria-expanded={!collapsed} style={secondaryButtonStyle(t)}>
              {collapsed ? '▾ Expand' : '▴ Collapse'}
            </button>
          )}
        </div>
      )}

      {!(collapsed && canCollapse) && (loaded ? (
        <>
          {/* One header bar: format dropdown · status · actions. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: `0 0 ${SPACE.md}px`, flexWrap: 'wrap', minHeight: 36 }}>
            {typeSelect}
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: FONT.size.sm, color: t.text3 }}>
              <span aria-hidden style={{ width: 6, height: 6, borderRadius: 3, background: t.ok }} />
              <span>{current.result.cached || savedOnly ? `Saved${savedAt ? ` · ${savedAt}` : ''}` : 'Generated and saved'}</span>
            </span>
            {!savedOnly && (
              <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap', marginLeft: 'auto', alignItems: 'center' }}>
                {current.editMode ? (
                  <>
                    {current.isDirty && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: FONT.size.sm, color: t.warn, fontWeight: FONT.weight.semibold }}><span aria-hidden style={{ width: 7, height: 7, borderRadius: 4, background: t.warn }} />Unsaved changes</span>}
                    <button onClick={() => performSave(selectedType)} disabled={isBusy} style={saveButtonStyle(t, isBusy)}>
                      {isBusy ? 'Saving…' : <><IconCheck size={14} /> Save changes</>}
                    </button>
                    <button onClick={() => requestDiscard(selectedType)} disabled={isBusy} style={secondaryButtonStyle(t)}>Discard</button>
                  </>
                ) : (
                  <>
                    {canManage && <button className="mb-vl-ghost" aria-label="Edit diagram" title="Edit" onClick={() => startEdit(selectedType)} style={ghostButtonStyle(t)}><IconEdit size={15} /><span className="mb-vl-lbl">Edit</span></button>}
                    <button className="mb-vl-ghost" onClick={() => requestRegenerate(selectedType)} disabled={current.status === 'loading'} style={ghostButtonStyle(t)} aria-label="Regenerate" title="Regenerate"><IconRepeat size={15} /><span className="mb-vl-lbl">Regenerate</span></button>
                    {moreItems.length > 0 && <MoreMenu t={t} items={moreItems} />}
                  </>
                )}
              </div>
            )}
          </div>

          {isStale && !current.editMode && (
            <div role="status" style={noticeStyle(t, 'warn')}>
              <strong style={{ color: t.warn }}>Review updated</strong> since this was made.{savedOnly ? '' : ' Regenerate to refresh it.'}
            </div>
          )}

          {current.confirmAction && (
            <div style={{ ...noticeStyle(t, 'danger'), display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ color: t.danger, flex: 1, minWidth: 200 }}>
                {current.confirmAction === 'discard'
                  ? 'Discard your unsaved changes? This can\'t be undone.'
                  : current.confirmAction === 'regenerate'
                    ? 'Regenerate this diagram? Your edited version will be replaced by a new one.'
                    : current.confirmAction === 'delete'
                      ? `Delete this ${currentMeta?.label || 'diagram'}? It will be removed from this entry and from review. This can't be undone.`
                      : 'Restore the original AI version? Your saved edits will be replaced and can\'t be recovered.'}
              </span>
              <button
                onClick={() => (current.confirmAction === 'discard' ? performDiscard(selectedType)
                  : current.confirmAction === 'regenerate' ? (cancelConfirm(selectedType), run(selectedType, true))
                  : current.confirmAction === 'delete' ? performDelete(selectedType)
                  : performRestore(selectedType))}
                style={{ ...secondaryButtonStyle(t), background: t.danger, border: `1px solid ${t.danger}`, color: '#fff' }}>
                Yes, {current.confirmAction}
              </button>
              <button onClick={() => cancelConfirm(selectedType)} style={secondaryButtonStyle(t)}>Cancel</button>
            </div>
          )}

          {current.saveStatus === 'error' && (
            <div style={noticeStyle(t, 'danger')}>
              <span style={{ color: t.danger }}>{current.saveError}{current.editMode ? ' Your edits are still here — try saving again.' : ''}</span>
            </div>
          )}
          {current.saveStatus === 'saved' && !current.editMode && (
            <div style={{ fontSize: FONT.size.sm, color: t.ok, marginBottom: SPACE.sm, animation: 'medbook-scrim-in 220ms ease', display: 'flex', alignItems: 'center', gap: 6 }}><IconCheck size={14} /> Saved</div>
          )}

          {current.editMode ? (
            currentMeta.family === 'graph' ? (
              <Suspense fallback={<RendererFallback t={t} />}>
                <Renderer diagram={current.draft} editable onDraftChange={next => changeDraft(selectedType, next)} />
              </Suspense>
            ) : (
              <div style={{ width: '100%', height: 'clamp(320px, 65vh, 520px)', borderRadius: RADIUS.lg, overflow: 'hidden', border: `1px solid ${t.accent}55` }}>
                <Suspense fallback={<RendererFallback t={t} />}>
                  <Editor diagram={current.draft} onDraftChange={next => changeDraft(selectedType, next)} />
                </Suspense>
              </div>
            )
          ) : (
            <div className="mb-vl-stage">
              <Suspense fallback={<RendererFallback t={t} />}>
                <Renderer diagram={current.result.visualization.graphData} />
              </Suspense>
            </div>
          )}

        </>
      ) : (
        <>
          {current.error && (
            <div style={noticeStyle(t, current.errorKind === 'in_progress' ? 'info' : 'danger')}>
              <span style={{ color: current.errorKind === 'in_progress' ? t.navActiveText : t.danger }}>{current.error}</span>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {typeSelect}
            <button onClick={() => run(selectedType, false)} disabled={current.status === 'loading'} style={primaryButtonStyle(t, current.status === 'loading')}>
              {current.status === 'loading' ? (
                <>
                  <span style={{ display: 'inline-block', width: 12, height: 12, border: `2px solid ${t.border}`,
                    borderTop: `2px solid ${t.text3}`, borderRadius: RADIUS.circle, animation: 'medbook-spin .7s linear infinite' }} />
                  {elapsedSec < 6 ? 'Generating…' : `Still working… ${elapsedSec}s`}
                </>
              ) : (
                <><IconSparkle size={14} /> Generate {currentMeta.label}</>
              )}
            </button>
          </div>

          {/* Suggest a format — optional and secondary; it only switches the
              dropdown, never generates on its own. */}
          {!savedOnly && recommendState.status !== 'loaded' && (
            <button onClick={runRecommend} disabled={recommendState.status === 'loading' || current.status === 'loading'}
              style={{ ...secondaryButtonStyle(t), marginTop: SPACE.md, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <IconSparkle size={13} />
              {recommendState.status === 'loading' ? 'Finding the best format…' : 'Suggest the best format'}
            </button>
          )}
          {!savedOnly && recommendState.status === 'error' && (
            <div style={{ fontSize: FONT.size.sm, color: t.text3, marginTop: 8 }}>{recommendState.error}</div>
          )}
          {!savedOnly && recommendState.status === 'loaded' && (
            <div style={{ ...noticeStyle(t, 'info'), marginTop: SPACE.md, marginBottom: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8, fontWeight: FONT.weight.semibold, color: t.text2 }}>
                <IconSparkle size={13} /> Suggested format
              </div>
              {recommendState.rationale && <div style={{ color: t.text2, marginBottom: 10 }}>{recommendState.rationale}</div>}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {recommendState.recommended.map(key => (
                  <button key={key} onClick={() => setSelectedType(key)} style={key === selectedType ? selectedChipStyle(t) : secondaryButtonStyle(t)}>
                    {TYPE_BY_KEY[key]?.label || key}
                  </button>
                ))}
                <button onClick={() => setRecommendState({ status: 'idle', recommended: [], rationale: '', error: '' })}
                  style={{ ...secondaryButtonStyle(t), background: 'none', border: '1px solid transparent', color: t.text3 }}>
                  Dismiss
                </button>
              </div>
            </div>
          )}
        </>
      ))}
    </div>
  );
}

// Small line pictograms, one per diagram format (16px, 1.5 stroke).
const GLYPHS = {
  mind_map: <><circle cx="8" cy="8" r="2.2" /><path d="M8 5.8V2.5M10 9.2l3 1.8M6 9.2l-3 1.8" /><circle cx="8" cy="2" r=".9" /><circle cx="13.5" cy="11.3" r=".9" /><circle cx="2.5" cy="11.3" r=".9" /></>,
  knowledge_network: <><circle cx="3" cy="4" r="1.6" /><circle cx="13" cy="3.5" r="1.6" /><circle cx="8" cy="9" r="1.6" /><circle cx="4" cy="13" r="1.6" /><circle cx="13" cy="12.5" r="1.6" /><path d="M4.3 5l2.6 2.8M11.8 4.6L9.1 7.9M6.9 10.1l-1.8 1.8M9.3 9.8l2.4 1.8" /></>,
  clinical_flowchart: <><rect x="5" y="1.5" width="6" height="3.5" rx="1" /><path d="M8 5v2.2M8 7.2L4 9.8M8 7.2l4 2.6" /><rect x="1.5" y="10.5" width="5" height="3.5" rx="1" /><rect x="9.5" y="10.5" width="5" height="3.5" rx="1" /></>,
  mechanism_diagram: <><circle cx="3" cy="8" r="1.8" /><circle cx="13" cy="8" r="1.8" /><path d="M4.8 8h1.6M9.6 8h1.6" /><circle cx="8" cy="8" r="1.8" /><path d="M10.4 6.6l.8 1.4-.8 1.4" /></>,
  comparison_map: <><rect x="1.5" y="2" width="13" height="12" rx="2" /><path d="M8 2v12M1.5 6h13" /></>,
  visual_summary: <><rect x="1.5" y="2" width="13" height="3.5" rx="1.2" /><path d="M2.5 9h11M2.5 12.5h7" /></>,
};
function FormatGlyph({ type }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ flexShrink: 0 }}>
      {GLYPHS[type] || GLYPHS.mind_map}
    </svg>
  );
}

// The format switcher: a dropdown. The button shows the current format
// (pictogram + name); the menu lists all six, the current one marked and
// saved ones ticked. Closes on pick, outside click or Escape; arrow keys
// move through the list. Options are buttons with aria-pressed, so screen
// readers hear which format is on.
function TypeSelect({ t, value, onChange, options, isSaved }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const ref = useRef(null);
  const current = options.find(o => o.key === value) || options[0];
  // Open upward when the list wouldn't fit below the button (it ran off the
  // bottom of phone screens); otherwise downward as before.
  const toggle = () => {
    if (!open) {
      const el = ref.current;
      const r = el?.getBoundingClientRect();
      // Measure against the scroll area it lives in (that clips it), else the window.
      let box = { top: 0, bottom: window.innerHeight };
      for (let n = el?.parentElement; n; n = n.parentElement) {
        if (/(auto|scroll|hidden)/.test(getComputedStyle(n).overflowY)) { box = n.getBoundingClientRect(); break; }
      }
      const need = options.length * 44 + 24;
      const below = r ? box.bottom - r.bottom : Infinity;
      const above = r ? r.top - box.top : 0;
      setUp(below < need && above > below);
    }
    setOpen(o => !o);
  };
  useEffect(() => {
    if (!open) return undefined;
    const onDown = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = e => {
      if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector('.mb-vl-tab')?.focus(); return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const opts = Array.from(ref.current?.querySelectorAll('.mb-vl-opt') || []);
      if (!opts.length) return;
      e.preventDefault();
      const i = opts.indexOf(document.activeElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % opts.length : (i <= 0 ? opts.length - 1 : i - 1);
      opts[next].focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown, { passive: true });
    document.addEventListener('keydown', onKey);
    // Start keyboard users on the current option.
    ref.current?.querySelector('.mb-vl-opt[aria-pressed="true"]')?.focus({ preventScroll: true });
    // If it fits neither above nor below, nudge the page just enough to show all of it.
    const raf = requestAnimationFrame(() => ref.current?.querySelector('[role="menu"]')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }));
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={ref} role="group" aria-label="Diagram format" style={{ position: 'relative', display: 'inline-flex', minWidth: 0, maxWidth: '100%' }}>
      <button type="button" className="mb-vl-tab" aria-haspopup="true" aria-expanded={open} onClick={toggle}
        style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 40, padding: '0 12px 0 14px', minWidth: 0, maxWidth: '100%',
          background: t.surface2, border: `1px solid ${t.border}`, borderRadius: RADIUS.md, color: t.text, cursor: 'pointer',
          fontFamily: 'Inter,sans-serif', fontSize: FONT.size.md, fontWeight: FONT.weight.semibold, whiteSpace: 'nowrap' }}>
        <span style={{ display: 'inline-flex', color: t.text3 }}><FormatGlyph type={current?.key} /></span>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{current?.label}</span>
        <IconChevronDown size={15} style={{ color: t.text3, flexShrink: 0, marginLeft: 2,
          transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 160ms ease' }} />
      </button>
      <div role="menu" hidden={!open} style={{ position: 'absolute', left: 0, ...(up ? { bottom: 'calc(100% + 6px)' } : { top: 'calc(100% + 6px)' }), zIndex: 40,
        minWidth: 260, maxWidth: 'calc(100vw - 32px)', background: t.surface, border: `1px solid ${t.border}`,
        borderRadius: RADIUS.lg, boxShadow: elevation(t, 'lg'), padding: 6,
        display: open ? 'flex' : 'none', flexDirection: 'column', gap: 2, animation: 'medbook-fade-in 140ms ease' }}>
        {options.map(({ key, label }) => {
          const on = key === value;
          const saved = isSaved && isSaved(key);
          return (
            <button key={key} type="button" role="menuitemradio" aria-checked={on} aria-pressed={on} data-type={key}
              className="mb-vl-opt" onClick={() => { setOpen(false); onChange(key); }}
              style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 42, padding: '0 12px',
                background: on ? t.surface2 : 'transparent', border: 'none', borderRadius: RADIUS.md, cursor: 'pointer',
                textAlign: 'left', fontFamily: 'Inter,sans-serif', fontSize: FONT.size.base,
                fontWeight: on ? FONT.weight.semibold : FONT.weight.medium, color: on ? t.text : t.text2 }}>
              <span style={{ display: 'inline-flex', color: on ? t.text : t.text3 }}><FormatGlyph type={key} /></span>
              <span style={{ flex: 1 }}>{label}</span>
              {saved && (
                <span aria-label="saved" title="Saved" style={{ display: 'inline-flex', alignItems: 'center', gap: 4,
                  fontSize: FONT.size.xs, color: t.ok, fontWeight: FONT.weight.semibold }}>
                  <IconCheck size={13} /> Saved
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MoreMenu({ t, items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <span ref={ref} style={{ position: 'relative', display: 'inline-flex' }}>
      <button aria-label="More actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}
        className="mb-vl-ghost" style={{ ...ghostButtonStyle(t), width: 36, padding: 0, justifyContent: 'center' }}>
        <IconMoreVertical size={16} style={{ transform: 'rotate(90deg)' }} />
      </button>
      {open && (
        <span role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 30, minWidth: 230,
          background: t.surface, border: `1px solid ${t.border}`, borderRadius: RADIUS.md, boxShadow: elevation(t, 'lg'),
          padding: 6, display: 'flex', flexDirection: 'column' }}>
          {items.map(item => (
            <button key={item.label} role="menuitem" onClick={() => { setOpen(false); item.onClick(); }}
              style={{ textAlign: 'left', background: 'none', border: 'none', borderRadius: RADIUS.sm, padding: '10px 12px',
                color: item.danger ? t.danger : t.text2, fontSize: FONT.size.base, fontWeight: FONT.weight.semibold,
                fontFamily: 'Inter,sans-serif', cursor: 'pointer', whiteSpace: 'nowrap' }}>
              {item.label}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

function SavedModeState({ t, status, error, onRetry }) {
  const box = { border: `1px dashed ${t.border}`, borderRadius: RADIUS.lg, padding: '20px 18px',
    fontSize: FONT.size.base, color: t.text3, lineHeight: 1.6, textAlign: 'center' };
  if (status === 'loading') {
    return (
      <div style={{ ...box, border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <span style={{ display: 'inline-block', width: 12, height: 12, border: `2px solid ${t.border}`,
          borderTop: `2px solid ${t.text3}`, borderRadius: RADIUS.circle, animation: 'medbook-spin .7s linear infinite' }} />
        Loading saved visualizations…
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div style={{ ...box, borderStyle: 'solid', borderColor: t.dangerBorder, background: t.dangerBg, color: t.danger }}>
        {error}
        <div style={{ marginTop: 10 }}>
          <button onClick={onRetry} style={secondaryButtonStyle(t)}>Try again</button>
        </div>
      </div>
    );
  }
  return (
    <div style={box}>
      <div style={{ fontWeight: FONT.weight.semibold, color: t.text2, marginBottom: 4 }}>No saved visualizations yet</div>
      Generate one from this entry's page and it will show up here.
    </div>
  );
}

function noticeStyle(t, tone) {
  const map = {
    warn: [t.warnBg, t.warnBorder], danger: [t.dangerBg, t.dangerBorder], info: [t.navActiveBg, t.navActiveBorder],
  };
  const [bg, border] = map[tone] || map.info;
  return { background: bg, border: `1px solid ${border}`, borderRadius: RADIUS.md, padding: '10px 14px',
    marginBottom: SPACE.md, fontSize: FONT.size.base, color: t.text2, lineHeight: 1.5 };
}

const BUTTON_BASE = {
  fontFamily: 'Inter,sans-serif', fontWeight: FONT.weight.semibold, fontSize: FONT.size.base,
  borderRadius: RADIUS.md, height: 40, padding: '0 16px', display: 'inline-flex', alignItems: 'center',
  justifyContent: 'center', gap: 8, whiteSpace: 'nowrap', boxSizing: 'border-box',
};

function primaryButtonStyle(t, busy) {
  return { ...BUTTON_BASE, background: busy ? t.surface3 : t.accent, border: `1px solid ${busy ? t.border : t.accent}`,
    color: busy ? t.text3 : '#fff', cursor: busy ? 'default' : 'pointer' };
}

function ghostButtonStyle(t) {
  return { ...BUTTON_BASE, height: 36, padding: '0 12px', background: 'transparent', border: '1px solid transparent', color: t.text2, cursor: 'pointer' };
}

function secondaryButtonStyle(t) {
  return { ...BUTTON_BASE, background: t.surface2, border: `1px solid ${t.borderStrong}`, color: t.text2, cursor: 'pointer' };
}

function selectedChipStyle(t) {
  return { ...BUTTON_BASE, background: t.navActiveBg, border: `1px solid ${t.navActiveBorder}`, color: t.navActiveText, cursor: 'pointer' };
}

function saveButtonStyle(t, busy) {
  return { ...BUTTON_BASE, background: busy ? t.surface3 : t.okBg, border: `1px solid ${busy ? t.border : t.okBorder}`,
    color: busy ? t.text4 : t.ok, cursor: busy ? 'default' : 'pointer' };
}

/**
 * The actual default export — calls NO hooks of its own, so the
 * isConfigured() early return is unconditionally safe (same reasoning
 * DetailView.js's own `AIService.isConfigured() && <AISections .../>`
 * gate relies on: the stateful component simply never mounts at all when
 * unconfigured, rather than mounting and bailing out partway through its
 * own hooks). Keeps this self-contained — DetailView.js doesn't need to
 * know this check exists at all.
 */
export default function VisualLearningPanel(props) {
  if (!VisualizationService.isConfigured()) return null;
  return <VisualLearningPanelContent {...props} />;
}
