'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { AssignError, claimsService, type Agent } from '@/lib/claims';

// Texts pending ARTS approval.
const MESSAGES: Record<AssignError['code'], string> = {
  forbidden: "You don't have permission to assign agents.",
  inactive: 'This agent is no longer active. Choose another one.',
  notFound: 'This agent no longer exists. Choose another one.',
  conflict: 'Another user already changed the agent. Showing the current one.',
  unknown: "We couldn't assign the agent. Please try again.",
};

interface Props {
  claimId: string;
  agent: Agent | null;
  onAssigned: (agent: Agent | null) => void;
  /** Re-reads the claim so the History shows the new record. */
  reload: () => Promise<void>;
}

/** ARTS only: the caller decides who sees it, the backend enforces the permission. */
export function ClaimAssignee({ claimId, agent, onAssigned, reload }: Props) {
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [selected, setSelected] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () => claimsService.listAgents().then(
      (list) => { setAgents(list); setListFailed(false); },
      () => setListFailed(true),
    ),
    [],
  );
  useEffect(() => { load(); }, [load]);

  const confirm = async () => {
    const chosen = agents?.find((a) => a.id === selected);
    if (saving || !chosen) return; // no double submit
    setSaving(true);
    setError(null);
    try {
      const saved = await claimsService.assignAgent(claimId, { agentId: chosen.id, expectedAgentId: agent?.id ?? null });
      onAssigned(saved ?? chosen);
      setSelected('');
      await reload().catch(() => setError("The agent was assigned, but we couldn't refresh the History. Reload the page."));
    } catch (err) {
      const code = err instanceof AssignError ? err.code : 'unknown';
      setError(MESSAGES[code]); // the selection is kept so the user can retry
      if (err instanceof AssignError && code === 'conflict') {
        setSelected('');
        if (err.currentAgent) onAssigned(err.currentAgent);
        await reload().catch(() => {});
      }
      if (code === 'inactive' || code === 'notFound') {
        setSelected('');
        await load();
      }
    }
    setSaving(false);
  };

  const options = (agents ?? []).filter((a) => a.id !== agent?.id);

  return (
    <div className="mt-3 space-y-2">
      <p className="text-sm text-gray-700">{agent ? <>Assigned to <strong>{agent.name}</strong></> : 'Unassigned'}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="claim-agent" className="text-sm font-medium text-gray-700">Assign agent</label>
        <select
          id="claim-agent"
          value={selected}
          disabled={saving || !agents}
          onChange={(e) => { setSelected(e.target.value); setError(null); }}
          className="px-3 py-1.5 border border-gray-300 rounded-md text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:bg-gray-50"
        >
          <option value="">{agents && options.length === 0 ? 'No active agents available' : 'Select an agent'}</option>
          {options.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        {(selected || saving) && (
          <Button onClick={confirm} disabled={saving}>
            {saving ? (<><Loader2 className="w-4 h-4 mr-2 animate-spin inline" />Saving...</>) : 'Confirm'}
          </Button>
        )}
      </div>
      {listFailed && (
        <p role="alert" className="text-sm text-red-700">
          We couldn&apos;t load the agents. <button type="button" onClick={load} className="font-medium underline">Retry</button>
        </p>
      )}
      {error && (
        <div role="alert" className="flex items-start space-x-2 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded text-sm">
          <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
