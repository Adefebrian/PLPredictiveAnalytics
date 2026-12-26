# Men joined to a career although the names differ

Written 22:04 WIB on 26 December 2026 by a script from `players.csv`, `player_valuations.csv` and `transfers.csv` (Transfermarkt), `nightly/squads.csv` and `fbref-2627`. The rule is `second_look()` in `engine/src/roster.rs`; it only
looks at men no equal name was found for, and takes nobody when two fit. Used from version 3.2 on.

**How the dates were compared.** Our squad file gives an age with one decimal, not a birth date. FBref gives years and days, counted to 23 December 2026 (that day fits 1,704 of 1,731 men whose names agree in both files).
Each man was first paired with FBref by club, minutes and name, without looking at the date; only then were the two birth dates put side by side.

## Birth date on both sides: 13 men, the same day for all 13

| Our name | Club | FBref name | Minutes, FBref and ours | Born, FBref | Transfermarkt name and number | Born, Transfermarkt | Days apart | Value, million euro | Others of his age, position and a name a little like his |
|---|---|---|---|---|---|---|---|---|---|
| Gabriel Magalhães | Arsenal | Gabriel Magalhães | 1440, 1440 | 1997-12-19 | Gabriel, 435338 | 1997-12-19 | 0 | 75 | Butta Magomedov (1997-12-25, Fakel Voronezh) |
| Yehor Yarmoliuk | Brentford | Yehor Yarmoliuk | 569, 569 | 2004-03-01 | Yegor Yarmolyuk, 717411 | 2004-03-01 | 0 | 32 | Yaroslav Krashevskiy (2004-03-16, FK Nizhny Novgorod) |
| Vitalii Mykolenko | Everton | Vitaliy Mykolenko | 1326, 1328 | 1999-05-29 | Vitaliy Mykolenko, 404842 | 1999-05-29 | 0 | 25 | none |
| Charly Alcaraz | Everton | Carlos Alcaraz | 56, 50 | 2002-11-30 | Carlos Alcaraz, 748319 | 2002-11-30 | 0 | 15 | Farès Chaïbi (2002-11-28, Eintracht Frankfurt) |
| Oliver McBurnie | Hull City | Oliver McBurnie | 1204, 1208 | 1996-06-04 | Oli McBurnie, 298477 | 1996-06-04 | 0 | 2.5 | Oliver Abildgaard (1996-06-10, Como 1907); Christian Oliva (1996-06-01, Santos Futebol Clube) |
| Abdul Fatawu Issahaku | Ipswich Town | Abdul Fatawu Issahaku | 978, 982 | 2004-03-08 | Abdul Fatawu, 864121 | 2004-03-08 | 0 | 20 | Abdulaziz Al-Aliwa (2004-02-11, Al-Kholood Club); Amar Fatah (2004-02-19, Dundee United FC) |
| Sindre Egeli | Ipswich Town | Sindre Egeli | 21, 19 | 2006-06-21 | Sindre Walle Egeli, 923504 | 2006-06-21 | 0 | 0.25 | none |
| Alisson Becker | Liverpool | Alisson | 1440, 1440 | 1992-10-02 | Alisson, 105470 | 1992-10-02 | 0 | 15 | Alireza Beiranvand (1992-09-21, no club) |
| Kostas Tsimikas | Liverpool | Kostas Tsimikas | 140, 138 | 1996-05-12 | Konstantinos Tsimikas, 338070 | 1996-05-12 | 0 | 4.5 | Dominik Kostka (1996-05-04, FK Mlada Boleslav) |
| Tymur Tutierov | Sunderland | Timur Tuterov | 155, 156 | 2005-06-11 | Timur Tuterov, 1079078 | 2005-06-11 | 0 | none | none |
| Andy Robertson | Tottenham Hotspur | Andy Robertson | 1014, 1017 | 1994-03-11 | Andrew Robertson, 234803 | 1994-03-11 | 0 | 7 | Rob Schoofs (1994-03-23, Union Saint-Gilloise); Andreas Oggesen (1994-03-18, Sönderjyske Fodbold); Andreas Maxsø (1994-03-18, Colorado Rapids) |
| Sávio | Tottenham Hotspur | Sávio | 356, 356 | 2004-04-10 | Savinho, 743591 | 2004-04-10 | 0 | 35 | none |
| Mykhailo Mudryk | Tottenham Hotspur | Mykhailo Mudryk | 17, 16 | 2001-01-05 | Mykhaylo Mudryk, 537860 | 2001-01-05 | 0 | 18 | none |

No pair is a day or more apart. The men in the last column were found by a much looser search than the engine's, to look for a second candidate; each was born on another day than the date FBref gives.

## No exact birth date on our side: 3 men, named on their own

They have not played, so FBref does not list them. The age agrees to the decimal of the squad file, and so does the club.

| Our name | Club | Age on 1 September, ours | Transfermarkt name and number | Born, Transfermarkt | Transfermarkt on his club | Value, million euro | Others |
|---|---|---|---|---|---|---|---|
| William Dennis | Bournemouth | 26.1 | Will Dennis, 582078 | 2000-07-10 | moved to Bournemouth 2026-06-30 | 0.35 | none |
| Kim Ji-Soo | Brentford | 21.7 | Ji-soo Kim, 709767 | 2004-12-24 | moved to Brentford 2026-06-30 | 1.8 | Seo-jin Kim (2005-01-07, Gimcheon Sangmu Football Club) |
| Talla Ndiaye | Liverpool | 18.7 | Mor Talla Ndiaye, 1414663 | 2008-01-06 | club on file Liverpool FC | none | Bara Sapoko Ndiaye (2007-12-31, Bayern Munich) |

These three are likely, not proven. None of them moves a match chance: the values are too low for the sixteen that count, or missing.

## Joined to this season's counts, not to a career

| Our name | Club | Name in the other file | How | Born, both files |
|---|---|---|---|---|
| Mohamed Belloumi | Hull City | Bachir Belloumi (FBref) | surname and minutes: 1,074 and 1,078 | 2002-06-01 and 2002-06-01 |
| Yehor Yarmoliuk | Brentford | Yehor Yarmolyuk (Wikipedia) | near surname and matches | not given there |
| Tymur Tutierov | Sunderland | Timur Tutyerov (Wikipedia), Timur Tuterov (FBref) | near surname, matches and minutes | not given there; FBref and Transfermarkt agree, above |

## Who moves a match chance

Mykolenko and Alcaraz (Everton), Gabriel Magalhães (Arsenal), Yarmoliuk (Brentford), Abdul Fatawu (Ipswich Town), Sávio (Tottenham Hotspur) and Alisson (Liverpool): `candidates.md`, last section.
