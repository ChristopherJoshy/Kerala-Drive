import test from 'node:test'
import assert from 'node:assert/strict'
import {
 ROAD_CLASSES,
 ROAD_FLAGS,
 SpacingRegistry,
 buildingSetback,
 catmullRomResample,
 clampRoadMargin,
 clampWidthTaper,
 classifyRoad,
 clothoidPoint,
 clothoidTransitionLength,
 computeLampOffset,
 computeSegmentTangents,
 constrainRoadWidth,
 distributeAlongArcLength,
 evalHermiteGrade,
 filletCorners,
 generatePropStations,
 getRoadSpec,
 ircMinRadius,
 junctionPriority,
 maxTurnAngle,
 minCornerRadius,
 minimumPairGap,
 poissonDiscSample,
 polylineLength,
 polylineStations,
 prunePolyline,
 resampleArcLength,
 samplePolyline,
 signedCurvatureAt,
 smoothEmbankmentFactor,
 smoothRoadGrades,
 smoothRoadPlan,
 summitVerticalCurveLength,
 superelevationAt,
 treeRoadClearance,
 validateLotClearance,
 validateRoad,
 validateSpacing,
 valleyVerticalCurveLength,
 verticalCurveLength,
} from '../src/roadConstraints.ts'
import {cornerFilletRadius,filletJunctionPath,taperedApproachWidths} from '../src/junctions.ts'
import {smoothRoute} from '../src/roadGraph.ts'
import {Atlas} from '../src/map.ts'
import {terrainSample} from '../src/terrain.ts'

test('road-class hierarchy covers all 9 classes with sensible ordering and clamping',()=>{
 const order=['trunk','primary','secondary','tertiary','unclassified','residential','service','track','path']
 for(let i=0;i<order.length;i++){
  const spec=ROAD_CLASSES[order[i]]
  assert.ok(spec.minWidth>0&&spec.defaultWidth>=spec.minWidth&&spec.maxWidth>=spec.defaultWidth)
  assert.ok(spec.maxGrade>0&&spec.maxVerticalCurvature>0&&spec.minCurveRadius>0)
  if(i>0)assert.ok(ROAD_CLASSES[order[i-1]].priority>spec.priority)
 }
 assert.equal(classifyRoad(15,ROAD_FLAGS.main,'NH 66'),'trunk')
 assert.equal(classifyRoad(11.5,ROAD_FLAGS.main,'MC Road'),'primary')
 assert.equal(classifyRoad(9.4,ROAD_FLAGS.main,'District Link'),'secondary')
 assert.equal(classifyRoad(8.5,0),'tertiary')
 assert.equal(classifyRoad(6.4,0),'unclassified')
 assert.equal(classifyRoad(4.8,0),'residential')
 assert.equal(classifyRoad(3.6,0),'service')
 assert.equal(classifyRoad(3.6,ROAD_FLAGS.track),'track')
 assert.equal(classifyRoad(1.8,ROAD_FLAGS.path),'path')

 assert.equal(constrainRoadWidth(0,ROAD_FLAGS.main,'primary'),ROAD_CLASSES.primary.defaultWidth)
 assert.equal(constrainRoadWidth(100,ROAD_FLAGS.main,'primary'),ROAD_CLASSES.primary.maxWidth)
 assert.ok(junctionPriority(14,ROAD_FLAGS.main)>junctionPriority(10,ROAD_FLAGS.main))
 assert.ok(junctionPriority(14,ROAD_FLAGS.main,true)<junctionPriority(4,ROAD_FLAGS.path,false))
})

test('clampWidthTaper enforces lateral taper limit forward and backward',()=>{
 const stations=[0,10,20,30,40]
 const widths=[14,14,6,14,14]
 const out=clampWidthTaper(widths,stations,0.2)
 // 2 * 0.2 = 0.4 m width change per m driven -> max 4 m change per 10 m span.
 assert.equal(out[2],6)
 assert.ok(out[1]<=10.001&&out[3]<=10.001)
 for(let i=1;i<out.length;i++){
  assert.ok(Math.abs(out[i]-out[i-1])<=0.4*(stations[i]-stations[i-1])+1e-6)
 }
 const road=['r',14,ROAD_FLAGS.main,'Bridge Approach',1,[0,0,10,0,20,0,30,0]]
 road.widths=new Map([[0,14],[2,14],[4,6],[6,6]])
 const tapered=taperedApproachWidths(road)
 assert.equal(tapered[2],6)
 assert.ok(tapered[1]<=10.001)
})

test('polyline pruning, filleting, and Catmull-Rom preserve pinned junctions and bridges',()=>{
 const raw=[0,0,0,0,10,0,20,0,20,0.01,40,0,40,40]
 const pruned=prunePolyline(raw,0.05)
 assert.deepEqual(pruned,[0,0,40,0,40,40])
 assert.equal(polylineLength(pruned),80)

 const mid=samplePolyline(pruned,50)
 assert.ok(Math.abs(mid.x-40)<1e-6&&Math.abs(mid.z-10)<1e-6)
 assert.ok(Math.abs(mid.dx)<1e-6&&Math.abs(mid.dz-1)<1e-6)

 // Filleting rounds the 90-degree corner while pinning start, end, and pinned index.
 const filleted=filletCorners(pruned,8,{steps:5,maxDeviation:1.5})
 assert.equal(filleted[0],0);assert.equal(filleted[1],0)
 assert.equal(filleted.at(-2),40);assert.equal(filleted.at(-1),40)
 assert.ok(filleted.length>pruned.length)
 assert.ok(maxTurnAngle(filleted).angleRad<maxTurnAngle(pruned).angleRad*0.35)
 assert.ok(polylineLength(filleted)<polylineLength(pruned))

 const pinned=new Set([1])
 const pinnedFillet=filletCorners(pruned,8,{pinnedIndices:pinned})
 assert.deepEqual(pinnedFillet,pruned)

 // Locked bridge span stays untouched.
 const bridgePts=[0,0,20,0,20,20]
 assert.deepEqual(smoothRoadPlan(bridgePts,ROAD_CLASSES.primary,{locked:true}),bridgePts)
 assert.deepEqual(filletJunctionPath(bridgePts,12,ROAD_FLAGS.main|ROAD_FLAGS.bridge),bridgePts)
 assert.ok(cornerFilletRadius(14,ROAD_FLAGS.main,6,0)>0)

 // Centripetal Catmull-Rom keeps pinned junction exact and obeys maxDeviation.
 const jagged=[0,0,20,0,40,12,60,0,80,0]
 const smooth=catmullRomResample(jagged,{pinnedIndices:new Set([2]),maxDeviation:1.0,sampleStep:5})
 assert.equal(smooth[0],0);assert.equal(smooth[1],0)
 assert.equal(smooth.at(-2),80);assert.equal(smooth.at(-1),0)
 let foundPin=false
 for(let i=0;i<smooth.length;i+=2)if(smooth[i]===40&&smooth[i+1]===12)foundPin=true
 assert.ok(foundPin,'pinned junction moved')

 const uniform=resampleArcLength([0,0,100,0],25)
 assert.equal(uniform.length/2,5)
 assert.equal(uniform[2],25);assert.equal(uniform[6],75)
})

test('curvature and superelevation match Kerala monsoon camber and banking limits',()=>{
 const left=[0,0,30,0,60,10]
 const right=[0,0,30,0,60,-10]
 const kL=signedCurvatureAt(left,1),kR=signedCurvatureAt(right,1)
 assert.ok(kL>0&&kR<0&&Math.abs(kL+kR)<1e-9)
 const spec=getRoadSpec('primary')
 const straight=superelevationAt(0,spec)
 assert.equal(straight.crossfall,spec.normalCamber)
 assert.equal(straight.bankAngleRad,0)
 const sharp=superelevationAt(0.2,spec)
 assert.ok(sharp.crossfall>0&&sharp.crossfall<=spec.maxSuperelevation)
 const neg=superelevationAt(-0.2,spec)
 assert.ok(neg.crossfall<0&&Math.abs(neg.crossfall)<=spec.maxSuperelevation)
})

test('vertical curve smoothing bounds grade and curvature while locking bridge endpoints',()=>{
 const stations=[0,10,20,30,40,50,60,70,80]
 // Sharp 4 m spike in the middle simulating a DEM kink.
 const heights=[10,10,10,10,14,10,10,10,10]
 const spec=ROAD_CLASSES.primary
 const smoothed=smoothRoadGrades(heights,stations,spec,{maxDeltaY:3.5})
 assert.equal(smoothed[0],10)
 assert.equal(smoothed.at(-1),10)
 const rawMaxGrade=Math.max(...heights.slice(1).map((h,i)=>Math.abs(h-heights[i])/10))
 const newMaxGrade=Math.max(...smoothed.slice(1).map((h,i)=>Math.abs(h-smoothed[i])/10))
 assert.ok(newMaxGrade<rawMaxGrade)
 assert.ok(newMaxGrade<=spec.maxGrade*1.05)

 // Locked interior index keeps exact height.
 const lockedIdx=new Set([4])
 const kept=smoothRoadGrades(heights,stations,spec,{lockedIndices:lockedIdx,maxDeltaY:3.5})
 assert.equal(kept[4],14)
 assert.deepEqual(smoothRoadGrades(heights,stations,spec,{locked:true}),heights)

 // Monotone Hermite interpolation does not overshoot flat peaks.
 const tangents=computeSegmentTangents([0,10,10,0],[0,10,20,30],0.5)
 assert.equal(tangents[1],0);assert.equal(tangents[2],0)
 assert.equal(evalHermiteGrade(10,10,0,0,10,0.5),10)
 assert.equal(verticalCurveLength(0.04,-0.02,12),72)

 // C2 quintic embankment factor hits 1, 0.5, 0 exactly.
 assert.equal(smoothEmbankmentFactor(0,1,8),1)
 assert.equal(smoothEmbankmentFactor(1,1,8),1)
 assert.equal(smoothEmbankmentFactor(4.5,1,8),0.5)
 assert.equal(smoothEmbankmentFactor(8,1,8),0)
 assert.equal(smoothEmbankmentFactor(12,1,8),0)
})

test('SpacingRegistry enforces clearances across negative coordinates and prevents overlaps',()=>{
 const reg=new SpacingRegistry(16)
 assert.equal(reg.insert(-10,-20,4,'building',1),true)
 // Overlapping or too-close building rejected.
 assert.equal(reg.insert(-5,-20,4,'building',2),false)
 // Sufficient gap accepted: 4 + 4 + 1.2 = 9.2 m min.
 assert.equal(reg.insert(-0.5,-20,4,'building',3),true)
 assert.equal(reg.insert(-10,-20,1,'tree',4),false)
 assert.ok(reg.queryRadius(-10,-20,12,'building').length===2)
 assert.equal(reg.size,2)
 assert.ok(minimumPairGap('lamp','lamp')>=12)
 assert.ok(buildingSetback(14,ROAD_FLAGS.main,false)>buildingSetback(14,ROAD_FLAGS.main,true))
 assert.ok(treeRoadClearance('tree','trunk')>treeRoadClearance('bush','residential'))
 assert.ok(computeLampOffset(14,ROAD_FLAGS.main,1)>7)
 assert.ok(computeLampOffset(14,ROAD_FLAGS.main,-1)<-7)
 assert.equal(clampRoadMargin(0.5,2.0,1.8),3.3)
 assert.equal(clampRoadMargin(3.0,2.0,1.8),2.0)
 reg.clear()
 assert.equal(reg.size,0)
})

test('arc-length prop distribution stays continuous across segment splits',()=>{
 const whole=distributeAlongArcLength([0,100],20)
 const partA=generatePropStations(0,37,20)
 const partB=generatePropStations(37,63,20)
 const combined=[...partA,...partB].map(p=>p.station)
 assert.deepEqual(combined,whole)
 assert.deepEqual(combined,[20,40,60,80])
})

test('validation helpers flag defects and pass clean roads, lots, and layouts',()=>{
 assert.ok(validateRoad({width:-2,flags:0,points:[0,0,10,0]}).some(i=>i.code==='width-invalid'))
 assert.ok(validateRoad({width:8,flags:0,points:[0,0,NaN,5]}).some(i=>i.code==='coord-nonfinite'))
 const steep=validateRoad({
  width:14,
  flags:ROAD_FLAGS.main,
  points:[0,0,10,0,20,0,20,10],
  heights:[0,3,6,9],
 })
 assert.ok(steep.some(i=>i.code==='grade-too-steep'))
 assert.ok(steep.some(i=>i.code==='sharp-corner'||i.code==='curve-too-tight'))
 const tightArc=validateRoad({
  width:14,
  flags:ROAD_FLAGS.main,
  points:[0,0,10,3,18,9,22,18],
 })
 assert.ok(tightArc.some(i=>i.code==='curve-too-tight'))

 const clean=validateRoad({
  width:10,
  flags:ROAD_FLAGS.main,
  points:[0,0,40,0,80,0],
  heights:[5,6,7],
 })
 assert.equal(clean.length,0)

 const badSpace=validateSpacing([
  {x:0,z:0,radius:1,kind:'lamp'},
  {x:4,z:0,radius:1,kind:'lamp'},
 ])
 assert.ok(badSpace.some(i=>i.code==='spacing-overlap'))

 const badLot=validateLotClearance([0,0,10,0,10,10,0,10],0.4,14,ROAD_FLAGS.main,false)
 assert.ok(badLot.some(i=>i.code==='setback-violation'))
 const okLot=validateLotClearance([0,0,10,0,10,10,0,10],5.0,14,ROAD_FLAGS.main,false)
 assert.equal(okLot.length,0)
})

test('smoothRoute rounds sharp corners while pinning endpoints within deviation bounds',()=>{
 const raw=[[0,0],[40,0],[40,40]]
 const out=smoothRoute(raw,{filletRadius:8,maxDeviation:1.2,sampleStep:5})
 assert.deepEqual(out[0],[0,0])
 assert.deepEqual(out.at(-1),[40,40])
 assert.ok(out.length>raw.length)
 const flat=out.flat()
 assert.ok(polylineStations(flat).at(-1)<80)
})

test('IRC:73 radii, clothoid spirals, vertical sight curves, and Poisson-disc sampling',()=>{
 assert.ok(ircMinRadius(80,0.07,0.15)>220&&ircMinRadius(80,0.07,0.15)<240)
 const ls=clothoidTransitionLength(20,100,60)
 assert.ok(ls>0&&ls<=60)
 const pt=clothoidPoint(ls,100,ls)
 assert.ok(Math.abs(pt.curvature-0.01)<1e-6&&pt.x>0&&pt.z>0&&pt.theta>0)
 assert.ok(Math.abs(summitVerticalCurveLength(4,80)-58.18)<0.1)
 assert.ok(Math.abs(valleyVerticalCurveLength(4,80)-59.53)<0.1)
 assert.ok(valleyVerticalCurveLength(4,80)>summitVerticalCurveLength(4,80))
 let seed=42
 const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)|0;return (seed>>>0)/4294967296}
 const pts=poissonDiscSample(-20,-20,40,40,6,rng)
 assert.ok(pts.length>=15)
 for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++){
  assert.ok(Math.hypot(pts[i].x-pts[j].x,pts[i].z-pts[j].z)>=6-1e-6)
 }
})

test('terrainSample clears acute hillside Y-fork gore wedges below both roads',()=>{
 const map=new Atlas()
 map.coastDistance=()=>50000
 // Steep hillside where raw terrain rises sharply over the lower main road.
 map.height=(x,z)=>1500+Math.max(0,z-2)*0.9+x*0.02
 const main=['r',10,1,'Main',1,[0,0,80,0]]
 const fork=['r',8,1,'Fork',2,[20,0,60,24]]
 map.index(main);map.index(fork)
 // Probe a gore wedge point close to both main (z=0, edge=1.5) and fork.
 const x=32,z=6.5
 const sample=terrainSample(map,x,z,4)
 const mainH=map.roadHeight(map.at(x,z).roads.find(s=>s.road===main),x,z)
 const forkH=map.roadHeight(map.at(x,z).roads.find(s=>s.road===fork),x,z)
 assert.ok(sample.y<mainH-0.1,'terrain pierced main road inside Y-fork gore')
 assert.ok(sample.y<forkH-0.1,'terrain pierced fork road inside Y-fork gore')
})
