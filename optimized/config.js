/* Static, allow-listed engine builds. No large game binaries are hosted here. */
(() => {
  const games = {
    "need-for-speed-most-wanted-online": {
      key:"nfsmwo", name:"Need for Speed: Most Wanted Online", company:"PlakMP", version:"1.0",
      passthrough:true,
      original:"https://web.nfsmwo.com/"
    },
    "a-difficult-game-about-climbing": {
      key:"climbing", name:"A Difficult Game About Climbing", company:"Pontypants", version:"1.2.61",
      base:"https://cdn.jsdelivr.net/gh/web-ports/adgac@main/",
      loader:"Build/adgac.loader.js", data:{file:"Build/adgac.data",first:1,last:14},
      code:{file:"Build/adgac.wasm",first:1,last:3}, downloadMB:320,
      original:"https://rawcdn.githack.com/freebuisness/html/main/672-fix2.html"
    },
    "hollow-knight": {
      key:"hollow", name:"Hollow Knight", company:"Team Cherry & Truffled", version:"1.1",
      base:"https://cdn.jsdelivr.net/gh/aukak/hollow-knight@2fc2e7149f0d5b2609b135ab48f00fd973930635/",
      loader:"Build/hktruffled.loader.js", data:{file:"Build/hktruffled.data",first:1,last:45},
      code:{file:"Build/hktruffled.wasm",first:1,last:2}, downloadMB:913,
      original:"https://rawcdn.githack.com/freebuisness/html/main/468-fix2.html"
    },
    "getting-over-it-with-bennett-foddy": {
      key:"getting", name:"Getting Over It with Bennett Foddy", product:"Getting Over It", company:"Bennett Foddy", version:"1.7",
      base:"https://cdn.jsdelivr.net/gh/giorgirick2-gif/game-webports-onawebsite@main/getting-over-it/",
      loader:"Build/GettingOverIt.loader.js", data:{file:"Build/GettingOverIt.data",first:1,last:32},
      code:{file:"Build/GettingOverIt.wasm",first:1,last:2}, downloadMB:692,
      original:"https://rawcdn.githack.com/freebuisness/html/main/557-fix2.html"
    },
    "60-seconds-reatomized": {
      key:"seconds", name:"60 Seconds Reatomized", product:"60 Seconds", company:"Robot Gentleman", version:"1.0",
      base:"https://cdn.jsdelivr.net/gh/usheje883-maker/60-Seconds-Webport@main/",
      loader:"Build/Build.loader.js", data:{file:"Build/Build.data.unityweb.",first:0,last:5,plain:true},
      code:"Build/Build.wasm.unityweb", downloadMB:null,
      original:"https://rawcdn.githack.com/freebuisness/html/main/858.html"
    }
  };
  const profiles = {
    cool:{name:"Serin",fps:30,height:480,width:854,description:"30 FPS hedefi · en fazla 480p. Eski cihazlar için önerilen."},
    balanced:{name:"Dengeli",fps:60,height:720,width:1280,description:"60 FPS hedefi · en fazla 720p. Daha akıcı, daha fazla yük."},
    native:{name:"Sınırsız",fps:0,height:0,width:0,description:"Motorun kare hızı ve ekran çözünürlüğü. Daha fazla ısınabilir."}
  };
  window.COMPLAY_POWER = Object.freeze({games, profiles, storageKey:"playcom-game-power-v1", version:1});
})();
