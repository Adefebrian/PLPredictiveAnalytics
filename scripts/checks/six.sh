S=/Users/brianeedsleep/Documents/PLPredictiveAnalytics/scripts/checks; cd $S; export WHY=1
for g in ${1:-2645355,2645369 2645359,2645361 2645363,2645376}; do timeout 100 bun subs.ts $g > six.$g.log 2>&1 & done; wait; cat six.*.log | grep -v "^$" | cut -c1-330
