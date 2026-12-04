// Categorical colors are decorative; labels, legends and values carry meaning.
export const BI_CATEGORY_COLORS = ['#2563eb','#0f766e','#b45309','#be123c','#7c3aed','#0e7490','#a21caf','#4d7c0f'];
export function biCategoryColor(label:string){
 let hash=2166136261;for(const character of label){hash^=character.charCodeAt(0);hash=Math.imul(hash,16777619);}
 return BI_CATEGORY_COLORS[(hash>>>0)%BI_CATEGORY_COLORS.length];
}
