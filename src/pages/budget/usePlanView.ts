import { useEffect, useState } from 'react'
import type { BudgetItem } from '../../domain/monthlyBudget'
import type { PlanDestination } from '../../state/navigation'
import { readOpenPlanGroups, readPlanGrouping, rememberOpenPlanGroups, rememberPlanGrouping, type PlanGroupingChoice } from '../../state/planGroups'
import { groupPlanItems, matchesPlanDestination, planGroupKey } from '../planRows'
import { usePlanSearch } from '../usePlanSearch'
import type { MonthBudget } from './useMonthBudget'

/**
 * How Plan is being browsed: search, whose items, open groups and grouping.
 * It outlives PlanPage, so a trip to Month and back keeps them (they reset on reload),
 * and "Review Immy's items" can be set from Month or Home before Plan is on screen.
 */
export function usePlanView({ budget, items, month, view, planDestination, planItemId, reviewPersonId, mobilePresentation, initialBrowse }: { budget: MonthBudget; /** What the list holds: items now, and any still to start. */ items: BudgetItem[]; month: string; view: 'plan' | 'month'; planDestination?: PlanDestination | null; planItemId?: string; reviewPersonId?: string; mobilePresentation: boolean ; initialBrowse?: PlanBrowse}) {
 const {adults,labels,transferAccounts}=budget
 const [ownerFilter,setOwnerFilter]=useState(initialBrowse?.owner??'All')
 const [openGroups,setOpenGroups]=useState(readOpenPlanGroups)
 const [grouping,setGrouping]=useState(readPlanGrouping)
 const chooseGrouping=(value:PlanGroupingChoice)=>{rememberPlanGrouping(value);setGrouping(value)}
 useEffect(()=>rememberOpenPlanGroups(openGroups),[openGroups])
 const {query,updateSearch,endSearch,captureBrowseScroll}=usePlanSearch({month,planDestination,mobilePresentation,initialQuery:initialBrowse?.query})
 const destinationItems=items.filter(item=>matchesPlanDestination(item,planDestination,labels))
 // "Review Immy's items": the Plan filtered to the accounts that person owns, with every group holding them open.
 const reviewPerson=(personId:string)=>{const name=adults.find(person=>person.id===personId)?.name;if(!name)return;setOwnerFilter(name);if(query)updateSearch('');const {groups}=groupPlanItems(destinationItems,{query:'',owner:name},labels,grouping,transferAccounts.map(account=>account.accountId));setOpenGroups(open=>({...open,...Object.fromEntries(groups.map(group=>[group.key,true]))}))}
 // Arriving from Home's "Review Immy's items": apply it once per visit.
 const [appliedReview,setAppliedReview]=useState<string|undefined>()
 if(reviewPersonId&&reviewPersonId!==appliedReview){setAppliedReview(reviewPersonId);reviewPerson(reviewPersonId)}
 // An item opened from Month may sit in a closed group: open it, and Plan's focus finds the row once it renders.
 const planItem=planItemId?items.find(row=>row.id===planItemId):undefined,planItemGroup=planItem&&planGroupKey(planItem,grouping,labels)
 const revealGroup=view==='plan'&&!planDestination?planItemGroup:undefined
 const [revealedGroup,setRevealedGroup]=useState<string|undefined>()
 if(revealGroup!==revealedGroup){setRevealedGroup(revealGroup);if(revealGroup&&!openGroups[revealGroup])setOpenGroups({...openGroups,[revealGroup]:true})}
 return {query,updateSearch,endSearch,captureBrowseScroll,ownerFilter,setOwnerFilter,openGroups,setOpenGroups,grouping,chooseGrouping,destinationItems,reviewPerson}
}

/** What Plan's search and chip hold, kept by the app across a trip to Spending (reset on reload). */
export type PlanBrowse = { query: string; owner: string }

export type PlanView = ReturnType<typeof usePlanView>
