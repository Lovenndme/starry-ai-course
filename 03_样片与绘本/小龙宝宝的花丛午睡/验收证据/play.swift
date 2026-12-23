import Foundation
import AVFoundation
let url = URL(fileURLWithPath:CommandLine.arguments[1])
let p=AVPlayer(url:url)
p.isMuted = true
let now=Date()
var n=0
let token=p.addPeriodicTimeObserver(forInterval: CMTime(value:1,timescale:2),queue:.main){t in
 if n%12==0 {print("media seconds",t.seconds,"clock",Date().timeIntervalSince(now),"rate",p.rate)}
 n+=1
}
let note=NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime,object:p.currentItem,queue:.main){_ in
 print("Playback ended",p.currentTime().seconds,"seconds",n,"clock samples",Date().timeIntervalSince(now),"wall")
 exit(0)
}
p.play()
RunLoop.main.run(until:Date().addingTimeInterval(52))
print("Playback incomplete",p.currentTime().seconds,p.currentItem?.error as Any)
exit(1)
