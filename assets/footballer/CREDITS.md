# Where the figures come from

| Part | Source | Licence |
|---|---|---|
| Bodies, heads, hair, base textures | [Microsoft Rocketbox avatars](https://github.com/microsoft/Microsoft-Rocketbox) | MIT, copyright (c) 2020 Microsoft |
| Running, kicking, diving, getting up | [Carnegie Mellon University motion capture database](http://mocap.cs.cmu.edu), BVH conversion by Bruce Hahne | Free to use; CMU asks to be credited |
| How long each position keeps the ball, how far it is carried, how a team moves | [SkillCorner Open Data](https://github.com/SkillCorner/opendata) | MIT |
| Shape of a team in and out of possession, runs and speeds | [Bassek et al. 2025, integrated spatiotemporal and event data](https://springernature.figshare.com/articles/dataset/An_integrated_dataset_of_spatiotemporal_and_event_data_in_elite_soccer/28196177) | CC BY 4.0 |
| Where a shot ends in the goal | [StatsBomb Open Data](https://github.com/statsbomb/open-data), 898 matches | Free for research, StatsBomb asks to be named |
| Number, time and reason of substitutions | [Transfermarkt open dataset](https://github.com/dcaribou/transfermarkt-datasets) | CC0 |
| How often the video assistant steps in | Published counts for 2024/25 by [ESPN](https://global.espn.com/football/story/_/id/40894476/how-var-decisions-affect-premier-league-club-2024-25) | Figures only, cited |
| Shirt, shorts and sock colours | Kit boxes on English Wikipedia, page linked per club in `data/kits.json` | CC BY-SA 4.0 |
| Skin tone and hair colour | Measured from each player's own photo, listed with author and licence in `data/photos.json` | See each photo |

Cloth, falls, faces in motion, ball, grass and stadium are made by the code in this repository.

The heads are generic people, not likenesses. A player without a photo gets one neutral middle tone; it is never guessed from a name or a nationality. Only colours and the kind of pattern are taken from the kits, never sponsor or maker marks. Bristol City's kit fields are empty at the source, so it wears the red and white its article describes, marked as not measured.

Nothing here comes from a commercial football game.
