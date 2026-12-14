# Roboti

## ROB-001 — Ruční akce v doku

- **Popis** — Na kartě robota v části Údržba → Dok lze vysypat prach a umýt mop. U podporovaných doků lze také zapnout a vypnout sušení mopu.
- **Zdroj** — [#220](https://github.com/h0nz1k/homebrain/issues/220).
- **Priorita** — MVP.
- **Akceptace** — Panel zobrazuje pouze akce s nalezenou vazbou pro daného robota. Novou akci lze spustit v doku, včetně nabíjení, pokud dok nehlásí chybu. Běžící vysypávání nebo mytí lze v doku zastavit. Každý příkaz vyžaduje potvrzení a výsledek se zobrazí u akce.
- **Povolené služby** — Pouze `switch.turn_on` a `switch.turn_off` na `dock_dust_emptying`, `dock_mop_washing` a `dock_mop_drying`. Integrace hledá povolené přepínače podle domény a překladového klíče na zařízení doku stejného robota.
