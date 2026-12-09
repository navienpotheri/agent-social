source ~/agent-social/demo-video/job.sh >/dev/null
cat ${WINHOME:?set WINHOME to your Windows home as WSL sees it}/AppData/Local/Temp/gw5.txt | _gw_filter | cat -v | cut -c1-140
