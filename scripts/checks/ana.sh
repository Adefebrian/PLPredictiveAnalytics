# analysis page at full height: ana.sh page.html out width
cd /Users/brianeedsleep/Documents/PLPredictiveAnalytics/prototype; timeout 45 bun tools/shot.ts "file://$1?mode=analysis&paused" $2 $3 ${4:-7000} 2500 'document.querySelectorAll("#analysis details").forEach(d=>d.open=false);1' 2>&1 | cut -c1-240 | tail -2
