// Fictional roadside jokes, keyed to the same districts as the jobs directory.
// A character's context comes from the location, never from inferred ethnicity.
import type {Gesture} from './gestures.ts'
type Local={gesture:Gesture,snack:string,ml:string,line:string,protest:string,accent:number,tempo:number}
export const districtLife:Record<string,Local>={
 Thiruvananthapuram:{gesture:'shade',snack:'Beach peanuts',ml:'കോവളത്തേക്കാണോ?',line:'Kovalam? Even the waves need a parking spot today.',protest:'Those peanuts have a queue too!',accent:0x13a9af,tempo:1.02},
 Kollam:{gesture:'point',snack:'Chips & cashews',ml:'എന്തെടുക്കുന്നെടാ? ചിപ്സ് തിരിച്ചു താ!',line:'One porotta. Extra curry. And who took my chips?',protest:'എന്തെടുക്കുന്നെടാ? · Oi! Put those chips back!',accent:0xea4735,tempo:1.22},
 Pathanamthitta:{gesture:'salute',snack:'Banana fritters',ml:'ആറന്മുളയിലേക്ക് പോകാമോ?',line:'The Aranmula mirror saw you take two fritters.',protest:'Even your reflection owes me one!',accent:0xe28935,tempo:.96},
 Alappuzha:{gesture:'row',snack:'Boat race chips',ml:'വള്ളംകളിക്ക് വരുന്നോ?',line:'Your horn is off beat. Row with the rest of us!',protest:'My boat crew needs those snacks!',accent:0x168fc2,tempo:1.12},
 Kottayam:{gesture:'catch',snack:'Tapioca crisps',ml:'റബ്ബറിന് ഇന്നെന്താ വില?',line:'I check rubber prices before I check the weather.',protest:'That bill will bounce right back!',accent:0x629d53,tempo:.94},
 Idukki:{gesture:'pour',snack:'Tea & cardamom',ml:'മൂന്നാറിന് ഒരു ചൂട് ചായ?',line:'Munnar tea. Strong enough for the next hairpin.',protest:'Pay up before the mist rolls in!',accent:0x20835a,tempo:1},
 Ernakulam:{gesture:'wave',snack:'Ferry rolls',ml:'ബോട്ടാണോ മെട്രോയാണോ?',line:'Water Metro or road? My tea is already on the ferry.',protest:'No express lane past the till!',accent:0x7256ca,tempo:1.09},
 Thrissur:{gesture:'drum',snack:'Pooram mixture',ml:'പൂരം കാണാൻ വരുമോ?',line:'Two horns and a bus brake. Almost a Pooram drum line.',protest:'I can hear that packet over the drums!',accent:0xc93a68,tempo:1.14},
 Palakkad:{gesture:'stretch',snack:'Rice murukku',ml:'നെൽപ്പാടം കണ്ടോ?',line:'Our rice crunches louder than your gearbox.',protest:'Every grain is accounted for!',accent:0xc78a28,tempo:.97},
 Malappuram:{gesture:'kick',snack:'Match-day puffs',ml:'കളി കാണാൻ വരുന്നോ?',line:'Five minutes to kick-off. Who parked in goal?',protest:'Handball! Straight red for that!',accent:0x239a85,tempo:1.17},
 Kozhikode:{gesture:'serve',snack:'Halwa & chips',ml:'ഹൽവ വേണോ, ചങ്ങായി?',line:'One taste of halwa and you’ll miss your bus.',protest:'ചങ്ങായി! Free samples are smaller!',accent:0xcf4e80,tempo:1.06},
 Wayanad:{gesture:'taste',snack:'Pepper crisps',ml:'കാപ്പി കുടിച്ചാലോ?',line:'The coffee wakes you up. The pepper keeps you up.',protest:'You forgot the pepper tax!',accent:0x98703d,tempo:.95},
 Kannur:{gesture:'clap',snack:'Beach buns',ml:'കടപ്പുറത്ത് പോകുന്നോ?',line:'Four tyres on the beach and sand in every seat.',protest:'You left a trail of crumbs all the way to the beach!',accent:0xbc6245,tempo:1.1},
 Kasaragod:{gesture:'whistle',snack:'Coconut bites',ml:'ബേക്കൽ കോട്ട കണ്ടോ?',line:'You can see my snack stall from Bekal Fort.',protest:'The fort lookout spotted you!',accent:0x397bb0,tempo:1.03}
}
export function localLife(name?:string){return name?districtLife[name]:undefined}
