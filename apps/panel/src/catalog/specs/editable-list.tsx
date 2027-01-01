import { useState } from 'react';
import { EditableList, moveListItem, type EditableListItem } from '@homebrain/ui';
import type { Spec } from '../types';

function EditableListDemo() {
  const [items, setItems] = useState<EditableListItem[]>([
    { uid: 'a', summary: 'Jablka', done: false },
    { uid: 'b', summary: 'Chléb', done: false },
    { uid: 'c', summary: 'Čaj', done: true },
  ]);

  return (
    <EditableList
      items={items}
      handlers={{
        onAdd: async (summary) => {
          const item = { uid: crypto.randomUUID(), summary, done: false };
          setItems((current) => [...current, item]);
          return item;
        },
        onUpdate: async (uid, patch) => {
          setItems((current) =>
            current.map((item) => (item.uid === uid ? { ...item, ...patch } : item)),
          );
          return true;
        },
      }}
      capabilities={{
        edit: true,
        remove: async (uid) => {
          setItems((current) => current.filter((item) => item.uid !== uid));
          return true;
        },
        reorder: async (uid, previousUid) => {
          setItems((current) => moveListItem(current, uid, previousUid));
          return true;
        },
        clear: async () => {
          setItems((current) => current.filter((item) => !item.done));
          return true;
        },
      }}
    />
  );
}

/** Interactive catalogue example with local data and all list capabilities enabled. */
export const editableListSpecs: Spec[] = [
  {
    id: 'editable-list',
    name: 'EditableList',
    summary: 'Seznam s přidáváním, odškrtáváním a volitelnými úpravami.',
    importName: 'EditableList',
    states: ['Úprava názvu', 'Ruční pořadí', 'A–Z', 'Koupeno', 'Vrácení smazané položky'],
    doText: 'Předávejte aktuální položky a povolte jen akce dostupné pro danou roli a seznam.',
    dontText:
      'Nevkládejte další ovládací prvky do názvu položky. Pro značky a ceny použijte sloty.',
    notes: 'Po úspěšném příkazu aktualizujte položky v nadřazené komponentě.',
    render: () => <EditableListDemo />,
  },
];
