import { useId, useState } from 'react';
import { DeviceIcon, DisclosureStrip, Icon, disclosureStripStyles } from '@homebrain/ui';
import type { Spec } from '../types';

function DisclosureStripDemo() {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  return (
    <div style={{ border: '1px solid var(--hb-b1)', borderRadius: 'var(--hb-radius-card)' }}>
      <style>{disclosureStripStyles()}</style>
      <DisclosureStrip
        icon={<DeviceIcon kind="wine-cooler" size={32} state="running" />}
        title={<strong>Vinotéka</strong>}
        readings={<span>12 °C</span>}
        status={
          <span style={{ display: 'inline-flex', marginInlineStart: 'auto' }}>
            <Icon name="check" size={18} />V pořádku
          </span>
        }
        expanded={expanded}
        controls={id}
        onToggle={() => setExpanded(!expanded)}
      />
      <div id={id} hidden={!expanded} style={{ padding: '0 12px 12px' }}>
        Cílová teplota 12 °C
      </div>
    </div>
  );
}

/** Interactive catalogue example of the disclosure shared by Wine and Coffee. */
export const disclosureStripSpecs: Spec[] = [
  {
    id: 'disclosure-strip',
    name: 'DisclosureStrip',
    summary: 'Kompaktní rozbalovací pruh se stavem, ikonou a volitelnými hodnotami.',
    importName: 'DisclosureStrip',
    states: ['Sbaleno', 'Rozbaleno'],
    doText: 'Připojte podrobnosti přes controls a jejich viditelnost řiďte stavem expanded.',
    dontText: 'Nevkládejte další tlačítka ani odkazy do rozbalovacího pruhu.',
    notes: 'Základní styly poskytuje disclosureStripStyles().',
    render: () => <DisclosureStripDemo />,
  },
];
