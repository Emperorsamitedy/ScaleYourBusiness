#!/usr/bin/env bash
# Made clips: nothing filmed, nothing of anybody. clips.sh <ffmpeg> <all|few>
F="$1"; mkdir -p .look/clips; cd .look/clips
H="-c:v libx264 -preset ultrafast -crf 26 -pix_fmt yuv420p"; A="-c:a aac -b:a 128k"
q(){ "$F" -v error -y "$@" || echo "clip failed: ${@: -1}"; }
bits=""; for k in 0 1 2 3 4 5 6 7 8 9 10 11; do bits="$bits,drawbox=x=$((k*90)):y=0:w=90:h=160:color=white:t=fill:enable='mod(floor(n/$((1<<k)))\,2)'"; done
# Every picture carries its own number in the top band; every half second a white flash of two pictures and a beep that starts with it.
q -f lavfi -i "color=c=0x101010:s=1080x1920:r=30:d=100${bits},drawbox=x=300:y=700:w=480:h=480:color=white:t=fill:enable='lt(mod(n\,15)\,2)'" -f lavfi -i "aevalsrc='if(lt(mod(t,0.5),0.04),0.8*sin(2*PI*3000*t),0)':s=48000:d=100" $H $A -shortest flash.mp4
[ "$2" = flash ] && exit 0
q -f lavfi -i "testsrc2=s=1080x1920:r=30:d=12" -f lavfi -i "sine=f=330:d=12" $H $A -shortest tall1.mp4
q -f lavfi -i "mandelbrot=s=1920x1080:r=30" -f lavfi -i "anoisesrc=d=12:a=0.05" -t 12 $H $A wide1.mp4
q -f lavfi -i "smptehdbars=s=8064x6048" -frames:v 1 -q:v 4 photo48.jpg
q -f lavfi -i "aevalsrc='0.4*sin(2*PI*110*t)*exp(-6*mod(t,0.5))+0.1*sin(2*PI*220*t)':d=95" song.mp3
q -f lavfi -i "testsrc2=s=1080x1920:r=30:d=6" -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -tag:v hvc1 phone.mov
head -c 200000 /dev/urandom > broken.mp4
q -f lavfi -i "testsrc2=s=720x1280:r=30:d=245" $H -an toolong.mp4
q -f lavfi -i "pal75bars=s=720x576:r=25:d=12" -f lavfi -i "sine=f=300:d=12" $H $A -shortest bars.mp4
[ "$2" = few ] && exit 0
q -f lavfi -i "testsrc2=s=1080x1920:r=60:d=12" -f lavfi -i "sine=f=440:d=12" $H $A -shortest tall60.mp4
q -f lavfi -i "gradients=s=1080x1920:r=30:d=12:speed=0.05:c0=orange:c1=teal" $H -an silent.mp4
q -f lavfi -i "testsrc=s=854x476:r=25:d=12" -f lavfi -i "sine=f=200:d=12" $H $A -shortest odd1.mp4
q -f lavfi -i "rgbtestsrc=s=1202x1198:r=24:d=12" $H -an odd2.mp4
q -f lavfi -i "life=s=270x480:r=30:mold=10:death_color=#203050:life_color=#ffcc88,scale=1080:1920:flags=neighbor" -t 12 $H -an life.mp4
q -f lavfi -i "testsrc2=s=1280x720:r=30:d=178,hue=H=t/20" -f lavfi -i "aevalsrc='0.2*sin(2*PI*(200+100*sin(t))*t)*lt(mod(t,3),2)':d=178" $H $A -shortest long1.mp4
q -f lavfi -i "gradients=s=720x1280:r=30:d=170:speed=0.02" -f lavfi -i "sine=f=250:b=4:d=170" $H $A -shortest long2.mp4
q -f lavfi -i "testsrc2=s=1920x1080:r=60:d=10" -f lavfi -i "sine=f=520:d=10" $H $A -shortest wide60.mp4
q -f lavfi -i "yuvtestsrc=s=1080x1350:r=30:d=12" $H -an four5.mp4
q -f lavfi -i "cellauto=s=540x960:r=30:rule=110,scale=1080:1920:flags=neighbor" -t 12 $H -an cell.mp4
q -f lavfi -i "sierpinski=s=1080x1920:r=30" -t 12 $H -an tri.mp4
ls -la
