# Roboti

## ROB-001 — Ruční akce v doku

- **Popis** — Na kartě robota v části Údržba → Dok lze vysypat prach a umýt mop. U podporovaných doků lze také zapnout a vypnout sušení mopu.
- **Zdroj** — [#220](https://github.com/h0nz1k/homebrain/issues/220).
- **Priorita** — MVP.
- **Akceptace** — Panel zobrazuje pouze akce s nalezenou vazbou pro daného robota. Novou akci lze spustit v doku, včetně nabíjení, pokud dok nehlásí chybu. Běžící vysypávání nebo mytí lze v doku zastavit. Každý příkaz vyžaduje potvrzení a výsledek se zobrazí u akce.
- **Povolené služby** — Pouze `switch.turn_on` a `switch.turn_off` na `dock_dust_emptying`, `dock_mop_washing` a `dock_mop_drying`. Integrace hledá povolené přepínače podle domény a překladového klíče na zařízení doku stejného robota.

## ROB-002 — Režim „Vysát, potom vytřít“

- **Popis** — Čtvrtý režim úklidu vedle Vysát, Mopovat a Obojí: robot nejdřív vysaje všechny vybrané místnosti a potom je vytře. Funguje při ručním spuštění, v předvolbách, výchozím nastavení, plánech i v paměti ovládání.
- **Zdroj** — [#272](https://github.com/h0nz1k/homebrain/issues/272).
- **Priorita** — MVP.
- **Akceptace** — Režim se nabízí jen robotu, jehož vlastní koordinátor v integraci HA Roborock hlásí `is_clean_then_mop_mode_supported` a jehož výběr režimu má volbu `vac_and_mop`; nikdy podle seznamu modelů. Pravidla jako u Obojí (bez Max+, důkladné trasy → Standardní, voda, odhad času = vysávání + vytírání). Start: režim → sání → voda → trasa, kontrola ustálení, pak `app_set_clean_sequence_type` s `type` 1 a kódy sání/vody/trasy z mapování integrace (u „Ponechat“ aktuální kód robota), pak start. Neznámý kód nebo chyba příkazu = úklid se nespustí. Robot nastavení nepotvrzuje: odpověď vždy hlásí `sequence` v `unconfirmed` a panel ukáže neutrální poznámku. Nastavení si robot pamatuje, proto podporovaný robot u ostatních režimů dostane před startem `type` 0; když se nepodaří, úklid se přesto spustí a hlásí `sequence` v `unconfirmed`. Robot bez schopnosti příkaz nikdy nedostane; požadavek na tento režim skončí chybou `vac_then_mop_unsupported`.
- **Povolené služby** — `vacuum.send_command` jen s příkazy `app_segment_clean` a `app_set_clean_sequence_type`, jen na vazbě vysavače daného robota a jen z backendového startu (`homebrain/robots/start`).
