# Mapa i trasy

[← README](../README.md)

## Tryby

Pasek u góry przełącza tryby, każdy z własnym paskiem narzędzi (warstwy, „Wycentruj” i „Przeskanuj mapę” są wspólne). Zaznaczanie kafli i panel ze szczegółami kafla działają tylko w trybie „Przegląd”. Na warstwie „Ścieżki” (od ok. 220 px na kafel) są **strzałki kierunku ruchu**: kierunek 1 w `.sli` oraz odbicie splinu (`mirror`) odwracają kierunek, oba naraz się znoszą; trasy kursów i podgląd łączenia też mają strzałki:

- **🗺️ Przegląd** — warstwy, edycja parametrów przystanków (klik w przystanek), pinezki do zadań.
- **🚌 Trasy kursów** — trasa z `.ttr` z przystankami, edycja trasy i przystanków (opis dalej).
- **🔗 Łączenia ścieżek** — tworzenie łączeń między węzłami ścieżek (opis dalej).
- **✏️ Edycja splinów** — zaznaczanie początków i końców splinów, przesuwanie, wysokość, nowe spliny (opis dalej).
- **🏠 VibeObjekty** — tworzenie własnych budynków ([opis](mapa.md#vibeobjekty)).
- **🔄 Obrót** — obracanie i przesuwanie fragmentu mapy ([opis](mapa.md#obrót-fragmentu-mapy)).
- **🛣️ Siatki ulic** — nazwane punkty i ulice ([opis](mapa.md#siatki-ulic)).

## Siatki ulic

Klik w mapę dodaje punkt, klik w istniejący go zaznacza; nazwę wpisuje się w panelu. „➕ Nowa ulica” i kolejne kliknięcia prowadzą jej przebieg. Siatka zapisuje się w `<folder mapy>/VibeGrid/grid.json`.

Punkty można przeciągać. Nowe położenie trafia do mapy dopiero po „✔ Zastosuj do mapy”: spliny i obiekty w „Zasięgu dopasowania” są odkształcane, a kopia trafia do `_vibe_backup`. Teren i malowanie zostają na miejscu. Każdy spline pozostaje jednym łukiem, więc długie spliny mogą się zmienić także poza zasięgiem; po zmianie sprawdź styki, skew i trasy.

## Obrót fragmentu mapy

Po zaznaczeniu obszaru podaje się kąt (przeciwnie do zegara) i przesunięcie w metrach. Opcje: dodawanie brakujących kafli i automatyczne łączenie jezdni. „Sprawdź (nic nie zapisuje)” pokazuje efekt przed zapisem.

## VibeObjekty

Budynek powstaje z obrysu (co najmniej 3 punkty klikane na mapie, bez przecięć), wysokości i tekstur ścian oraz dachu. „Zapisz i umieść” tworzy obiekt pod podaną ścieżką w `Sceneryobjects` i stawia go na mapie.

## Łączenia ścieżek

Węzeł to koniec splinu z ścieżką dla pojazdów (typ 0 lub 2 w `.sli`). Najechanie kursorem podświetla węzeł, klik wybiera koniec A, drugi klik koniec B; panel po prawej pokazuje o każdym: ID splinu, koniec/początek, numer ścieżki, **wysokość** (oś + wysokość ścieżki), nachylenie od podłoża, skew, azymut, przesunięcie od osi, kierunek ruchu i przyłączenie. Można łączyć **dowolne końce** (koniec z początkiem, koniec z końcem, początek z początkiem): łączenie wychodzi z końca splinu naprzód, a z początku „do tyłu” (azymut + 180°, nachylenie i skew z odwróconym znakiem), a prev/next ustawiane jest tylko wtedy, gdy koniec splinu jest zgodny z kierunkiem łączenia (koniec → początek) i wolny. Pole **„Łącz tylko węzły”** (domyślnie włączone) można wyłączyć: wtedy klik wskazuje **dowolny punkt mapy** (wysokość ścieżki, nachylenie i skew punktu wpisuje się w panelu; domyślnie z węzła po drugiej stronie), a klawisz **Ctrl** przy kliknięciu nadal przyciąga do najbliższego węzła. Łączenie z dowolnym punktem to jeden łuk styczny do węzła (co najmniej jeden koniec musi być węzłem). Podgląd (przerywana linia) i „✔ Utwórz łączenie” używają `invis_street.sli` — musi leżeć luzem w `_vibe/assets/Splines` (w OMSI jest zawsze luzem w `Splines`).

Geometria: gdy jeden łuk nie wystarcza, powstają dwa spliny (biarc: dwa łuki styczne do siebie i do obu spliny źródłowych). Wysokość zmienia się płynnie jedną sześcienną krzywą Hermite’a na całej długości (nachylenia na końcach = nachylenia przyłączanych splinów, na styku łuków ciągłe), skew rośnie liniowo od wartości węzła A do węzła B. Wpisy to `[spline_h]` dopisywane do kafla za ostatnim splinem (numery elementów na kaflu istniejących wpisów `.ttr` się nie zmieniają), a wolne końce przyłączanych splinów dostają `prev`/`next` nowych (kopia `.map.bak`). „Odwróć kierunek ścieżki” odbija nowe spliny (`mirror`), co odwraca kierunek ruchu; domyślnie ustawia się je według kierunku ruchu na przyłączonych ścieżkach.

Parametry pionowe `[spline_h]` (linijki 11–18 wpisu) ustalone z kafla Warszawa 2008: nachylenie na początku (°), nachylenie na końcu (°), różnica wysokości (m), skew na początku i na końcu, dwa parametry profilu bocznego i przesunięcie tekstury; zwykły `[spline]` jest płaski. Kierunek ruchu na ścieżce: kierunek 1 w `.sli` oraz odbicie splinu (`mirror`) odwracają go, a oba naraz się znoszą.

## Edycja splinów

Na mapie widać uchwyty początków (niebieskie) i końców (pomarańczowe) splinów. **Klik** zaznacza koniec splinu razem z końcami innych splinów leżącymi w tym samym miejscu (węzeł), **Shift+klik** dodaje lub odznacza; zaznaczonych może być wiele. Klawisze (kursor musi być nad mapą), Blender-owo:

- **G** — przesuwanie zaznaczonych końców myszą; klik / Enter zatwierdza, Esc lub prawy przycisk anuluje. Gdy zaznaczone są oba końce splinu, spline przesuwa się sztywno; gdy jeden, drugi koniec zostaje (pozycja i azymut), a spline staje się łukiem przez nowy punkt (zmienia się azymut, długość i promień po przesuwanym końcu). Początek splinu nie może wyjść poza kafel, w którym jest zapisany.
- **Z** — przesunięcie wysokości: ruch myszą w górę/dół (Shift — dokładniej, Ctrl — szybciej) albo wpisanie liczby (cyfry, `-`, `.`, Backspace); Enter lub klik zatwierdza. Zmiana jednego końca zmienia `z` i różnicę wysokości (drugi koniec zostaje na swojej wysokości); zwykły `[spline]` staje się wtedy `[spline_h]` (zachowując parametry profilu i przesunięcie tekstury).
- **B** — zaznaczanie prostokątem: dwa kliknięcia w przeciwległe rogi (Shift — dodaj do zaznaczenia); zaznaczane są wszystkie początki i końce splinów w prostokącie.
- **X / Y podczas G** — blokada osi (tylko X albo tylko Y; ponowne naciśnięcie odblokowuje); **Ctrl podczas G** — przyciąganie pierwszego zaznaczonego punktu do najbliższego końca innego splinu (czerwony okrąg pokazuje cel).
- **Ctrl+Z / Ctrl+Y** (także Ctrl+Shift+Z) — cofa i ponawia ostatnią zmianę kafli: przesunięcia, wysokości, nowe spliny, usunięcia, wyrównania i łączenia ścieżek (przyciski ↶/↷ w panelach pokazują nazwę operacji). Dziennik jest w pamięci (ostatnie 25 operacji), przywraca kafle bajt w bajt i odmawia, jeśli plik zmieniono poza aplikacją. Zmiany parametrów przystanków i tras kursów nie są w nim ujęte.
- **Delete** — usuwa spliny, do których należą zaznaczone punkty (cały węzeł = wszystkie spliny przy nim), razem z ich blokami `[rule]`, po potwierdzeniu. Odnośniki `prev`/`next` innych splinów do usuniętych (także w sąsiednich kaflach) są zerowane. Uwaga: numery elementów na kaflu późniejszych splinów z pojazdami się przesuwają, więc wpisy `.ttr` tras, które po nich następują, trzeba sprawdzić.
- **Alt** — przełącza **łuk / prostą**. Przy włączonym łuku (domyślnie) przesuwany koniec zagina spline (G) albo nowy spline jest łukiem stycznym do początku (N); przy prostej spline pozostaje prostą i **obraca się** wokół nieruszonego końca (zmienia się też długość). Stan widać w panelu (przycisk „Łuk (Alt)” / „Prosta (Alt)”).
- **N** — nowy spline: od zaznaczonego końca (naprzód od końca splinu, a od początku „do tyłu”; łuk styczny, stałe nachylenie, przyłączenie prev/next tylko od wolnego końca) albo, gdy nic nie zaznaczono, od miejsca kursora (prosta, wysokość z pola „Z początku”); drugi punkt wskazuje się myszą i zatwierdza klikiem. Plik `.sli` nowego splinu wybiera się z listy rozwijanej w panelu (pliki znane z mapy plus `invis_street.sli`); po zaznaczeniu punktu lista sama ustawia się na plik jego splinu. Po utworzeniu zaznaczany jest jego koniec, więc można od razu ciągnąć dalej klawiszem N.

**Kontrola spójności** (przycisk „🔍 Sprawdź mapę” w panelu): dla każdego połączenia koniec → początek porównuje przerwę (≥ 2 cm), załamek azymutu (≥ 0,1°), skok wysokości (≥ 2 mm), załamek nachylenia i różnicę skew (≥ 0,05) oraz symetrię odnośników prev/next i istnienie splinu docelowego; lista jest posortowana od najpoważniejszych. „Idź” przechodzi do miejsca połączenia i zaznacza węzeł, „Wyrównaj” (dla wysokości, nachylenia i skew) ustawia styk jako średnie z obu stron — drugie końce splinów zostają na swoich wysokościach, a płaski `[spline]` w razie potrzeby staje się `[spline_h]`. Przerw i załamków azymutu nie naprawia się automatycznie (G przesuwa końce).

Panel pokazuje dla zaznaczonych splinów wysokość początkową i końcową (Z), różnicę, długość, promień i azymut, a na mapie przy końcach splinów są etykiety Z (z podglądem na żywo podczas G i Z). Zapisy trafiają do kafli (kopie `.map.bak`), a indeks splinów odświeża się od razu, bez przeskanowania mapy.

## Skew, tekstury i zbliżenie

- **Skew** to ostatnie pola wpisu splinu (w `[spline_h]` pola 5 i 6 ogona, w `[spline]` pola 4 i 5) i wynosi `tan(Δ/2)`, gdzie Δ to zmiana azymutu na styku sąsiednich splinów: skew końca A = −tan(Δ/2), skew początku B = +tan(Δ/2) (ustalone na kaflu Warszawa 2008, także dla splinów odbitych; bez sąsiada = 0). Wyznacza ścięcie końca: punkt krawędzi w bocznej odległości `u` od osi (w prawo +) leży o `skew·u` dalej wzdłuż osi, na obu końcach do przodu — sąsiednie spliny zbiegające się pod kątem łączą się „na ukos” (miter), bez szczelin i nakładek. Mapa rysuje spliny jako wypełnione pasy z takimi ściętymi końcami (nowe pola w indeksie splinów wymagają jednorazowego „Przeskanuj mapę ponownie”; po edycjach indeks odświeża się sam).
- Po **przesunięciu lub obrocie** splinu (G, także przy wyłączonym łuku), po **wyrównaniu** i po **usunięciu** skew splinu i jego poprzednika/następnika ustawia się sam z nowego załamka azymutu (po usunięciu sąsiadowi wraca 0). Łączenia (invis_street) dopasowują skew do przyłączanych splinów (skew końca A = −skew początku B), a między własnymi łukami mają 0. „Wyrównaj” w kontroli spójności ustawia skew z geometrii, a kontrola zgłasza skew niezgodny z załamkiem azymutu.
- **Tekstury splinów** (warstwa „Tekstury”): z pliku `.sli` (kopia w `_vibe/assets`) czytane są `[texture]` (nazwa pliku), profile `[profile]` z indeksem tekstury i punkty `[profilepnt]` (x, wysokość, U, opcjonalnie skala V). Pas powstaje między kolejnymi punktami profilu; U biegnie w poprzek pasa, a V wzdłuż splinu z przesunięciem tekstury z wpisu (ciągłe między sąsiednimi splinami); skala V to czwarta liczba pierwszego punktu profilu (np. 0,167 = powtórzenie co 6 m, brak = 0,1). Pliki tekstur są szukane w folderze OMSI: podfolder `texture` obok `.sli`, folder `.sli`, `Texture`, `Maps/<mapa>/Texture` (wielkość liter bez znaczenia, a gdy nie ma pliku o danym rozszerzeniu — także `.dds`, `.tga`, `.bmp`, `.png`, `.jpg`); obsługiwane formaty: BMP, TGA, DDS (DXT1/3/5 i nieskompresowane), PNG, JPG. Obrazy są zmniejszane do ≤ 256 px, a rysowanie jest stopniowane: od ok. 1,5 px/m spliny dostają kolor średni tekstury najszerszego pasa, od ok. 3 px/m — prawdziwy wzór (dopasowany do kolejnych kawałków łuku, z mipmapami; limit 4000 kawałków na klatkę, resztę widać w kolorze średnim). Założenia nieweryfikowane w grze: znaczenie indeksu po `[profile]` (indeks tekstury) i czwartej liczby punktu (skala V).
- **Profile .sli:** od ok. 0,4 px na metr spliny są rysowane zgodnie z profilem z pliku `.sli`: każdy pas między kolejnymi punktami `[profilepnt]` osobno (z własną szerokością, położeniem i kolorem lub teksturą), a nie jednym pasem o pełnej szerokości przekroju; przy mniejszym zbliżeniu jest to jeden pas na spline. Profile wszystkich dróg ładują się w tle po wczytaniu mapy.
- **Kolejność warstw:** na całej mapie wyżej leży to, co ma większe Z: pasy sortuje się rosnąco po wysokości osi splinu (początek + dz/2) plus średniej wysokości krawędzi pasa nad osią (druga liczba punktu profilu), więc estakada leży nad ulicą, a krawężnik nad jezdnią tego samego splinu. Kolor pasa bez tekstury rozjaśnia się wraz z jego wysokością. Pole `dz` i przesunięcie tekstury są w indeksie splinów (po „Przeskanuj mapę ponownie”; do tego czasu `dz` = 0, kolejność wg wysokości początku).
- **Tylko edytor:** pole w pasku warstw. Włączone (domyślnie) pokazuje wszystkie spliny; wyłączone ukrywa spliny, których plik `.sli` ma znacznik `[onlyeditor]` (pomocnicze, widoczne tylko w edytorze) wraz z ich ścieżkami ruchu.
- **Zbliżenie** mapy sięga 160 px na metr (wcześniej 20); spliny poza ekranem są pomijane.

## Trasa kursu (.ttr)

Plik `.ttr` to lista wpisów `[track_entry]`: ID splinu lub obiektu · numer ścieżki ruchu w jego `.sli`/`.sco` · indeks kafla (kolejność `[map]` w `global.cfg`) · numer elementu na kaflu · długość · flaga. VibeEditor czyta potrzebne kafle `.map` na żądanie (bez ponownego skanowania mapy), znajduje spline/obiekt po ID, liczy przebieg wskazanej ścieżki (z kopii `.sli`/`.sco` w `_vibe/assets`) i rysuje go na mapie. Przystanki kursu bierze z `[station]` w `.ttp` (ID obiektu przystanku), a gdy go nie ma w `map-stops.json` — dopasowuje po nazwie. 4. linijka wpisu to pozycja splinu wśród splinów kafla mających ścieżkę dla pojazdów (typ 0 lub 2 w `.sli`; potwierdzone na kaflu Warszawa 2008; dla obiektów to analogiczne założenie, a pasek informacji zlicza rozbieżności osobno dla splinów i obiektów). Założenia nie potwierdzone w grze:, 6. to flaga (zawsze 0 w próbce), oraz to, że rysowany jest cały odcinek ścieżki, a nie tylko `długość` z `.ttr`.
