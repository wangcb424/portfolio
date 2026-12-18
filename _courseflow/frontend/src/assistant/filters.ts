import type {Seat} from '../api.ts';

export type Filter={minimum?:number;day?:string;start?:number;end?:number;teacher?:string;crn?:string;section?:string};
const days=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const week=[/\bmon(?:day)?s?\b|[周旬]一|星期一/i,/\btue(?:s(?:day)?)?\b|周二|星期二/i,/\bwed(?:nesday)?s?\b|周三|星期三/i,/\bthu(?:rs?(?:day)?)?\b|周四|星期四/i,/\bfri(?:day)?s?\b|周五|星期五/i,/\bsat(?:urday)?s?\b|周六|星期六/i,/\bsun(?:day)?s?\b|周[日天]|星期[日天]/i];
const fold=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
export function parseFilter(input:string):Filter {
 const s=input.normalize('NFKC'),f:Filter={};
 const minimum=s.match(/(?:at least|>=|≥|至少|不少于)\s*(\d{1,3})(?!\d)/i)||s.match(/(\d{1,3})\+\s*(?:seats|spots|个?空位)/i);
 if(minimum)f.minimum=Number(minimum[1]);
 else if(/\bopen (?:only|sections?|classes)|only (?:show )?open\b|with (?:open|available) (?:seats?|spots?)|有(?:空位|余位|位置)的|只看有位|未满/i.test(s))f.minimum=1;
 const day=week.findIndex(re=>re.test(s));if(day>=0)f.day=days[day];
 if(/morning|上午|早上/i.test(s))f.end=720;
 if(/afternoon|下午/i.test(s)){f.start=720;f.end=1080;}
 if(/evening|晚上/i.test(s))f.start=1080;
 const time=s.match(/\b(after|before)\s*(\d{1,2})(?::([0-5]\d))?\s*([ap]m)?\b/i);
 if(time){
  const hr=Number(time[2]),minutes=(time[4]?hr%12+(time[4].toLowerCase()==='pm'?12:0):hr)*60+Number(time[3]||0);
  if(time[1].toLowerCase()==='after')f.start=minutes+1;else f.end=minutes;
 }
 const cn=s.match(/(上午|下午|晚上)?(\d{1,2})(?:点|:)([0-5]\d)?(?:以|之)?(后|前)/);
 if(cn){const h=+cn[2],m=(h+(h<12&&/下午|晚上/.test(cn[1]||'')?12:0))*60+Number(cn[3]||0);delete f.start;delete f.end;if(cn[4]==='后')f.start=m+1;else f.end=m;}
 const teacher=s.match(/(?:prof(?:essor)?\.?|instructor|taught by|老师|教授)\s*[:：]?\s*([a-zÀ-ž'’-]{2,})/i)||s.match(/([a-zÀ-ž'’-]{2,})\s*(?:老师|教授)/i);
 if(teacher)f.teacher=teacher[1];
 return f;
}
export function matches(s:Seat,f:Filter,fresh:boolean){
 if(f.minimum!==undefined&&(!fresh||s.available<f.minimum))return false;
 if(f.teacher&&!fold(s.instructor).split(/[^\p{L}'’-]+/u).includes(fold(f.teacher)))return false;
 if(f.crn&&s.crn!==f.crn)return false;
 if(f.section&&s.sectionNumber.replace(/^0+/,'')!==f.section.replace(/^0+/,''))return false;
 if(!f.day&&f.start===undefined&&f.end===undefined)return true;
 return s.meetingSummary.split(';').some(meeting=>{
  if(f.day&&!meeting.includes(f.day))return false;
  if(f.start===undefined&&f.end===undefined)return true;
  const t=meeting.match(/(\d{1,2}):(\d{2})/);if(!t)return false;
  const minute=+t[1]*60+(+t[2]);return minute>=(f.start??0)&&minute<(f.end??1440);
 });
}
