# Dla rozwijających

[← README](../README.md)

## Stos

Electron + TypeScript (bez frameworka UI). Logika rdzenia (`src/main/core`) nie zależy od Electrona i ma testy.

## Układ kodu

- `src/main` — proces główny Electrona (IPC); `src/main/core` — logika bez Electrona, testowana
- `src/renderer` — interfejs
- `src/shared` — typy i obliczenia wspólne
- `tests` — testy rdzenia

## Wygląd

Interfejs stylizowany na Windows XP (motyw Luna): własny pasek tytułu z przyciskami okna (okno bez natywnej ramki), pasek menu, karty jak w oknie właściwości, okna dialogowe z niebieskim paskiem i pasek stanu. Kolory i czcionki są zmiennymi CSS na początku `src/renderer/styles.css`.

## Ikona

Ikona programu (`assets/icon.png`, `assets/icon.ico`) to ta sama grafika co w pasku tytułu: zielony zaokrąglony kwadrat z białą ramką i literą V. Jest ikoną okna, instalatora i pliku wykonywalnego, a pasek tytułu pokazuje ten sam plik.

## Do zrobienia

- Kolejne rodzaje zadań.
