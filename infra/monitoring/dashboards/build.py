# Builds dashboards/arena-overview.json (ROADMAP P7-04; docs/adr/0058). Edit the panels here, then
# run from infra/monitoring: python3 dashboards/build.py && pnpm biome format --write dashboards
import json
DS={"type":"prometheus","uid":"${datasource}"}
panels=[];pid=0;y=0
def row(title):
    global pid,y
    pid+=1; panels.append({"type":"row","title":title,"id":pid,"collapsed":False,"gridPos":{"h":1,"w":24,"x":0,"y":y}}); y+=1
def panel(kind,title,targets,w,h=7,unit=None,desc="",x=None,thresholds=None,legend=True):
    global pid
    pid+=1
    p={"type":kind,"title":title,"id":pid,"datasource":DS,"description":desc,
       "targets":[{"datasource":DS,"refId":chr(65+i),"expr":e,"legendFormat":l} for i,(e,l) in enumerate(targets)],
       "fieldConfig":{"defaults":{"unit":unit or "short"},"overrides":[]},"options":{}}
    if thresholds: p["fieldConfig"]["defaults"]["thresholds"]={"mode":"absolute","steps":[{"color":"green","value":None}]+[{"color":c,"value":v} for v,c in thresholds]}
    if kind=="timeseries": p["options"]={"legend":{"displayMode":"list","placement":"bottom","showLegend":legend},"tooltip":{"mode":"multi"}}
    if kind=="stat": p["options"]={"colorMode":"background","reduceOptions":{"calcs":["lastNotNull"]},"graphMode":"none"}
    p["_w"]=w;p["_h"]=h
    return p
def place(ps):
    global y
    x=0;h=max(p["_h"] for p in ps)
    for p in ps:
        p["gridPos"]={"h":p["_h"],"w":p["_w"],"x":x,"y":y}; x+=p["_w"]; del p["_w"];del p["_h"]; panels.append(p)
    y+=h
row("Is the game up?")
place([
 panel("stat","Roles running",[('count by (role) (arena_up)',"{{role}}")],6,4,desc="Processes reporting, per role (http, ws, worker)."),
 panel("stat","Ready",[('min(arena_ready)',"ready")],4,4,thresholds=[(1,"green")],desc="1 when every process reaches PostgreSQL and Valkey."),
 panel("stat","Open room sockets",[('sum(arena_ws_connections)',"sockets")],4,4,desc="People in live rooms right now."),
 panel("stat","Requests per second",[('sum(rate(arena_http_request_duration_seconds_count[5m]))',"req/s")],5,4,unit="reqps"),
 panel("stat","Server errors",[('sum(rate(arena_http_request_duration_seconds_count{http_status_class="5xx"}[5m])) / sum(rate(arena_http_request_duration_seconds_count[5m]))',"5xx")],5,4,unit="percentunit",thresholds=[(0.02,"red")],desc="Share of requests failing on our side (alert above 2%)."),
])
place([
 panel("timeseries","Requests by status",[('sum by (http_status_class) (rate(arena_http_request_duration_seconds_count[5m]))',"{{http_status_class}}")],12,unit="reqps"),
 panel("timeseries","Open room sockets",[('sum(arena_ws_connections)',"sockets")],12),
])
row("Is it fast?")
place([
 panel("timeseries","Bid replies",[('histogram_quantile(0.5, sum by (le) (rate(arena_bid_duration_seconds_bucket[5m])))',"p50"),('histogram_quantile(0.95, sum by (le) (rate(arena_bid_duration_seconds_bucket[5m])))',"p95"),('histogram_quantile(0.99, sum by (le) (rate(arena_bid_duration_seconds_bucket[5m])))',"p99")],12,unit="s",thresholds=[(0.3,"red")],desc="From a bid arriving to the engine's answer (alert: p95 over 300 ms for 10 minutes)."),
 panel("timeseries","Matchday screens",[('histogram_quantile(0.95, sum by (le) (rate(arena_http_request_duration_seconds_bucket{http_route=~"/api/seasons/:id/(matches|lineup|ready|live|table|scorecard).*"}[5m])))',"p95")],12,unit="s",thresholds=[(0.5,"red")],desc="Lineups, matches, live, table, scorecards (alert: p95 over 500 ms for 10 minutes)."),
])
place([
 panel("timeseries","Slowest routes (p95)",[('topk(8, histogram_quantile(0.95, sum by (le, http_route) (rate(arena_http_request_duration_seconds_bucket[5m]))))',"{{http_route}}")],12,unit="s"),
 panel("timeseries","Bids by outcome",[('sum by (outcome) (rate(arena_bid_duration_seconds_count[5m]))',"{{outcome}}")],12,unit="ops"),
])
row("Is work moving?")
place([
 panel("timeseries","Oldest bid waiting to be saved",[('max(arena_ledger_oldest_pending_seconds)',"oldest")],8,unit="s",thresholds=[(60,"red")],desc="Accepted bids wait in Valkey until the worker saves them (alert over 60 s)."),
 panel("timeseries","Oldest due job, per queue",[('max by (queue) (arena_jobs_oldest_due_seconds) > 0',"{{queue}}")],8,unit="s",thresholds=[(300,"red")],desc="Alert when any job has been due for 5 minutes."),
 panel("timeseries","Failed jobs (last 15 min)",[('max by (queue) (arena_jobs_failed_recent) > 0',"{{queue}}")],8),
])
row("Are we backed up?")
place([
 panel("stat","Last full backup",[('time() - max(arena_backup_last_success_timestamp_seconds)',"age")],6,4,unit="s",thresholds=[(93600,"red")],desc="Alert after 26 hours."),
 panel("stat","Last WAL archived",[('max(arena_postgres_archive_age_seconds)',"age")],6,4,unit="s",thresholds=[(900,"red")]),
 panel("stat","Archiving failing",[('max(arena_postgres_archive_failing)',"failing")],6,4,thresholds=[(1,"red")]),
 panel("stat","Fullest disk",[('max(1 - node_filesystem_avail_bytes{fstype!~"tmpfs|overlay|squashfs"} / node_filesystem_size_bytes{fstype!~"tmpfs|overlay|squashfs"})',"used")],6,4,unit="percentunit",thresholds=[(0.85,"red")]),
])
dash={"title":"Auction Arena: overview","uid":"arena-overview","tags":["arena"],"timezone":"browser","schemaVersion":41,"version":1,"editable":True,
 "description":"ROADMAP P7-04, docs/adr/0058. Import into Grafana Cloud; pick its Prometheus data source.",
 "refresh":"1m","time":{"from":"now-6h","to":"now"},
 "templating":{"list":[{"name":"datasource","type":"datasource","query":"prometheus","label":"Data source","current":{}}]},
 "panels":panels}
open('dashboards/arena-overview.json','w').write(json.dumps(dash,indent=2)+"\n")
print(len(panels))
