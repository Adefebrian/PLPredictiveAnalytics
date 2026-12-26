# one part of the analysis page by its heading: part.sh page out width height "heading" "js before"
cd /Users/brianeedsleep/Documents/PLPredictiveAnalytics/prototype; timeout 45 bun tools/shot.ts "file://$1?mode=analysis&paused" $2 $3 $4 2000 "$6;[...document.querySelectorAll('h2')].find(h=>h.textContent==='$5').closest('section').scrollIntoView();1" 2>&1 | cut -c1-240 | tail -1
