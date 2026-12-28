import React, { useState } from 'react';
import Ico from './Icon.jsx';
import { useStore } from '../store.jsx';
import { labelsFor, stepTat, tatRuleFor, tatStatusText } from '../data.js';
import { fmtWeekDT } from './format.js';
import { PrintSlipButton } from './PrintSlipButton.jsx';
import { AdvanceTag, AdviceSummary, Badge, adviceMaker, SpecialTag, Empty, Modal, PageHead, fmtDT, materialNames, materialSizes, orderRateText, statusText } from './ui.jsx';
import { ExportButtons } from './DataIO.jsx';
import Tabs from './Tabs.jsx';
import { usePaged } from './Pager.jsx';
import { useListFilter } from './ListFilter.jsx';
import { SeeMoreCell } from './DataTable.jsx';
import AdviceDetail from './AdviceDetail.jsx';

/**
 * Generic queue page. tabs: [{ key, label, stages:[...], filter?, title, Form, readOnly?, cols? }]
 * `cols` (optional) = extra named columns shown after Status, e.g. a "Delay" column:
 *   [{ label: 'Delay', value: (a) => '30 min', danger?: (a) => true }] – danger shows the cell in red.
 * `filter(a)` (optional) narrows a stage-matched tab further, e.g. splitting one stage
 * into "not started yet" / "started, not ended" rows. Form gets { a, sub, done }.
 *
 * Every row has a View button (read-only details + progress). Rows of a pending tab also
 * get an Action button (the step's form); History tabs (readOnly) only have View – plus an
 * Edit button when the tab has `Edit` (a form taking { a, sub, done, edit }) and
 * `editable(a)` says the record can still be corrected (the next step has not acted on it).
 */
export default function StagePage({ sub, module, title, subtitle, tabs, minimalSummary }) {
  const { state, can } = useStore();
  const L = labelsFor(sub);
  const [tabKey, setTabKey] = useState(tabs[0].key);
  const [sel, setSel] = useState(null); // { id, mode: 'view' | 'action' }
  // A tab may have `views` (e.g. To pay / Paid History): the open view's settings are laid over the tab's own.
  const [views, setViews] = useState({});
  const withView = (t, key) => (t.views ? { ...t, ...(t.views.find((v) => v.key === key) || t.views[0]), key: t.key, label: t.label } : t);
  const baseTab = tabs.find((t) => t.key === tabKey);
  const tab = withView(baseTab, views[baseTab.key]);
  const canAct = can(sub, module, 'action');
  const match = (t, a) => t.stages.includes(a.stage) && (!t.filter || t.filter(a));

  // a TAT rule on this step (Master → TAT Settings) adds a "TAT" column – red when late
  const tatCol = tatRuleFor(state.settings, sub, module) && {
    label: 'TAT',
    value: (a) => tatStatusText(stepTat(a, state.settings, module), fmtWeekDT),
    danger: (a) => !!stepTat(a, state.settings, module)?.late,
  };
  // Invoice (Sales) and Accounts see the rate and the order (ordered / dispatched / pending) of every truck
  const money = module === 'billing' || module === 'accounts';
  // the weighments (first / final / net) are shown on every step after the final weighment
  const showWeights = money || ['gatepass', 'grn'].includes(module);
  const rateCol = money && { label: 'Order Rate (₹/MT)', value: (a) => orderRateText(a, state) };
  // History tabs: who did THIS step
  const STEP_BY = {
    gatein: (a) => a.gateIn?.by, weighin: (a) => a.tare?.by, loading: (a) => a.loading?.endBy || a.loading?.by, weighout: (a) => a.final?.by,
    adjustment: (a) => a.invoiceAdjustment?.by, billing: (a) => a.docVerify?.by || a.billing?.by, gatepass: (a) => a.dispatch?.by, gateout: (a) => a.gateOut?.by,
    grn: (a) => a.grn?.by, accounts: (a) => a.accounts?.by,
  };
  const byCol = tab.readOnly && STEP_BY[module] && { label: 'Done by', value: (a) => STEP_BY[module](a) || '—' };
  // Action column: only as wide as the buttons this tab really shows (View, Edit, Action, and the print buttons given by `rowW`)
  const actW = 24 + 92 + (tab.readOnly && tab.Edit ? 88 : 0) + (!tab.readOnly ? 108 : 0) + (tab.rowActions ? tab.rowW || 150 : 0);
  const cols = [...(rateCol ? [rateCol] : []), ...(tab.cols || []), ...(byCol ? [byCol] : []), ...(tatCol ? [tatCol] : [])];

  const all = state.advices.filter((a) => a.type === sub);
  // search / party / date filter of the open tab
  const { rows, bar, reset } = useListFilter(all.filter((a) => match(tab, a)), {
    text: (a) => [a.no, a.party, a.transport?.vehicle, a.transport?.name, a.transport?.driver, materialNames(a), a.orderRef, a.billing?.invoiceNo, a.dispatch?.gatePassNo, a.grn?.grnNo].join(' '),
    party: (a) => a.party, date: (a) => a.arrival?.time || a.date, partyLabel: `All ${L.party}s`, placeholder: 'Search advice / truck / party / transporter / material…',
  });
  const { shown, pager } = usePaged(rows);
  const selected = sel && state.advices.find((a) => a.id === sel.id);
  const close = () => setSel(null);

  return (
    <>
      <PageHead
        title={`${sub === 'sales' ? 'Sales' : 'Purchase'} · ${title}`} sub={subtitle}
        right={
          // CSV / PDF of the trucks in the open tab, with the same columns as the table.
          <ExportButtons
            title={`${sub === 'sales' ? 'Sales' : 'Purchase'} ${title} – ${tab.label}`}
            filename={`${sub}-${module}-${tab.key}`}
            rows={rows}
            columns={[
              ['Advice', (a) => a.no], ['Date', (a) => fmtDT(a.date)], ['Truck No.', (a) => a.transport.vehicle], [L.party, (a) => a.party],
              ['Material', materialNames], ['Size', materialSizes], ...cols.map((c) => [c.label, c.value]), ['Status', statusText],
            ]}
          />
        }
      />
      <Tabs value={tabKey} onChange={(k) => { setTabKey(k); reset(); }} tabs={tabs.map((t) => ({ key: t.key, label: t.label, count: t.custom ? t.count?.(all) : all.filter((a) => match(withView(t, t.views?.[0]?.key), a)).length }))} />

      {tab.custom ? <tab.custom sub={sub} advices={all} /> : <>

      <div className="card">
        {baseTab.views && (
          <div className="seg" style={{ margin: '0 0 10px' }}>
            {baseTab.views.map((v) => <button key={v.key} type="button" className={(views[baseTab.key] || baseTab.views[0].key) === v.key ? 'on' : ''} onClick={() => { setViews((x) => ({ ...x, [baseTab.key]: v.key })); reset(); }}>{v.label}{v.key === baseTab.views[0].key && <> <span className="seg-count">{all.filter((a) => match(withView(baseTab, v.key), a)).length}</span></>}</button>)}
          </div>
        )}
        {bar}
        {rows.length === 0 ? (
          <Empty text="No trucks." />
        ) : (
          <div className="tbl-scroll"><table className="tbl stage-tbl">
            <colgroup>
              <col className="stage-col-action" style={{ width: actW }} />
              <col className="stage-col-advice" />
              <col className="stage-col-truck" />
              <col className="stage-col-party" />
              <col className="stage-col-material" />
              <col className="stage-col-size" />
              {cols.map((c) => <col className="stage-col-extra" key={c.label} />)}
              <col className="stage-col-status" />
            </colgroup>
            <thead>
              <tr><th>Action</th><th>Advice</th><th>Truck No.</th><th>{L.party}</th><th>Material</th><th>Size</th>{cols.map((c) => <th key={c.label}>{c.label}</th>)}<th>Status</th></tr>
            </thead>
            <tbody>
              {shown.map((a) => (
                <tr key={a.id}>
                  <td className="acts">
                    <button className="btn sm" onClick={() => setSel({ id: a.id, mode: 'view' })}><Ico name="view" />View</button>
                    {tab.readOnly && tab.Edit && tab.editable?.(a) && canAct && (
                      <button className="btn sm" onClick={() => setSel({ id: a.id, mode: 'edit' })}><Ico name="edit" />Edit</button>
                    )}
                    {tab.rowActions?.(a)}
                    {!tab.readOnly && (
                      <button className="btn primary sm" disabled={!canAct} title={canAct ? '' : 'You do not have permission for this step'}
                        onClick={() => setSel({ id: a.id, mode: 'action' })}><Ico name="action" />Action</button>
                    )}
                  </td>
                  <td><b>{a.no}</b><div className="muted">{fmtDT(a.date)}</div>{adviceMaker(a) && <div className="muted">{adviceMaker(a)}</div>}</td>
                  <td><span className="truck sm">{a.transport.vehicle}</span></td>
                  <td>{a.party}<SpecialTag on={a.special} remark={a.specialRemark} /><AdvanceTag on={/advance/i.test(a.payTerms || '')} /></td>
                  <td className="clip reveal-cell"><SeeMoreCell value={materialNames(a)} /></td>
                  <td className="clip reveal-cell"><SeeMoreCell value={materialSizes(a)} limit={18} /></td>
                  {cols.map((c) => (
                    <td key={c.label}>{c.danger?.(a) ? <span className="badge red">{c.value(a)}</span> : c.value(a)}</td>
                  ))}
                  <td><Badge a={a} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {pager}
      </div>
      </>}

      {selected && <AdviceDetail advice={selected} enabled={sel.mode !== 'view'} onCancel={close}>{(selected) => (
        <Modal title={`${tab.title || tab.label} – ${selected.no}${sel.mode === 'view' ? ' (View)' : sel.mode === 'edit' ? ' (Edit)' : ''}`} wide onClose={close}>
          <div className="no-print" style={{ textAlign: 'right', marginBottom: 6 }}><PrintSlipButton a={selected} title={tab.title || tab.label} rate={money} weights={showWeights} /></div>
          <AdviceSummary a={selected} hideItems minimal={minimalSummary} noPay={['gatein', 'weighin', 'loading', 'weighout', 'gateout'].includes(module)} rate={money} orderBox={money} weights={showWeights} />
          {sel.mode === 'edit' ? (
            tab.Edit && tab.editable?.(selected) && canAct ? (
              <div className="action-box">
                <tab.Edit a={selected} sub={sub} done={close} edit />
              </div>
            ) : <div className="alert">This record can no longer be edited – the next step has already been done.</div>
          ) : sel.mode === 'view' ? (
            tab.readOnly ? (
              <tab.Form a={selected} sub={sub} done={close} />
            ) : (
              tab.View ? <tab.View a={selected} sub={sub} done={close} /> : null
            )
          ) : (
            // stage (not filter) check: after e.g. "Start loading" the truck leaves this filtered
            // list but the same form must stay open and flip to its next view.
            tab.stages.includes(selected.stage) && canAct && (
              <div className="action-box">
                <tab.Form a={selected} sub={sub} done={close} />
              </div>
            )
          )}
        </Modal>
      )}</AdviceDetail>}
    </>
  );
}
