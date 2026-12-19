import { useEffect, useState, useCallback } from'react';
import { supabase } from'@/integrations/supabase/client';
import { useIsSuperAdmin } from '@/hooks/useIsSuperAdmin';
import { Card, CardContent, CardHeader, CardTitle } from'@/components/ui/card';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, Cell } from'recharts';

export function AnalyticsTab() {
 const isSuperAdmin = useIsSuperAdmin();
 const [analytics, setAnalytics] = useState<any>(null);
 const [loading, setLoading] = useState(true);
 const [errorMessage, setErrorMessage] = useState<string | null>(null);

 const loadAnalytics = useCallback(async () => {
  // Platform totals are SuperAdmin-only (also enforced in the database).
  if (!isSuperAdmin) {
   if (isSuperAdmin === false) setLoading(false);
   return;
  }
 try {
  setErrorMessage(null);
 const { data, error } = await supabase.rpc('get_admin_analytics');
 
 if (error) throw error;
 setAnalytics(data?.[0]);
 } catch (error) {
 console.error('Error loading analytics:', error);
  setErrorMessage(error instanceof Error ? error.message : 'Unable to load analytics metrics.');
 } finally {
 setLoading(false);
 }
 }, [isSuperAdmin]);

 useEffect(() => {
 loadAnalytics();
 }, [loadAnalytics]);

 // Set up realtime subscription for transactions and wallet changes
 useEffect(() => {
 const channel = supabase
 .channel('admin-analytics-realtime')
 .on(
'postgres_changes',
 {
 event:'*',
 schema:'public',
 table:'transactions',
 },
 () => {
 loadAnalytics();
 }
 )
 .on(
'postgres_changes',
 {
 event:'*',
 schema:'public',
 table:'pawbucks_activity',
 },
 () => {
 loadAnalytics();
 }
 )
 .on(
'postgres_changes',
 {
 event:'*',
 schema:'public',
 table:'merchant_pawbucks_activity',
 },
 () => {
 loadAnalytics();
 }
 )
 .subscribe();

 return () => {
 supabase.removeChannel(channel);
 };
 }, [loadAnalytics]);

 if (isSuperAdmin === false) {
  return (
  <Card>
  <CardHeader>
  <CardTitle>Platform totals are limited to SuperAdmins</CardTitle>
  </CardHeader>
  <CardContent>
  <p className="text-sm text-muted-foreground">Revenue, transaction and reward totals are only shown to SuperAdmin accounts.</p>
  </CardContent>
  </Card>
  );
 }

 if (loading) {
 return <div className="text-center py-8">Loading analytics...</div>;
 }

 if (errorMessage) {
  return (
  <Card>
  <CardHeader>
  <CardTitle>Analytics unavailable</CardTitle>
  </CardHeader>
  <CardContent className="space-y-3">
  <p className="text-sm text-muted-foreground">The analytics view could not load live platform totals.</p>
  <p className="text-sm text-destructive">{errorMessage}</p>
  </CardContent>
  </Card>
  );
 }

 const CHART_COLORS = [
'hsl(var(--chart-1))',
'hsl(var(--chart-2))',
'hsl(var(--chart-3))',
'hsl(var(--chart-4))',
'hsl(var(--chart-5))',
'hsl(var(--chart-6))',
 ];

 const chartData = [
 { name:'Users', value: analytics?.total_users || 0, fill: CHART_COLORS[0] },
 { name:'Merchants', value: analytics?.total_merchants || 0, fill: CHART_COLORS[1] },
 { name:'Transactions', value: analytics?.total_transactions || 0, fill: CHART_COLORS[2] },
 { name:'Refunds', value: analytics?.total_refunded_transactions || 0, fill: CHART_COLORS[3] },
 ];

 const revenueData = [
 { name:'GMV', value: analytics?.total_gmv || 0 },
 { name:'Rewards', value: (analytics?.total_rewards || 0) * 0.001 },
 { name:'Success Fee', value: analytics?.platform_revenue || 0 },
 ];

 return (
 <div className="space-y-6">
 <div>
 <h2 className="text-3xl font-bold">Platform Analytics</h2>
 <p className="text-muted-foreground">Detailed insights and performance metrics</p>
 </div>

 <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
 <Card>
 <CardHeader>
 <CardTitle>Platform Growth</CardTitle>
 </CardHeader>
 <CardContent>
 <ResponsiveContainer width="100%" height={300}>
 <BarChart data={chartData}>
 <CartesianGrid strokeDasharray="3 3" />
 <XAxis dataKey="name" />
 <YAxis />
 <Tooltip />
 <Bar dataKey="value" radius={[4, 4, 0, 0]}>
 {chartData.map((entry, index) => (
 <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
 ))}
 </Bar>
 </BarChart>
 </ResponsiveContainer>
 </CardContent>
 </Card>

 <Card>
 <CardHeader>
 <CardTitle>Revenue Breakdown</CardTitle>
 </CardHeader>
 <CardContent>
 <ResponsiveContainer width="100%" height={300}>
 <LineChart data={revenueData}>
 <CartesianGrid strokeDasharray="3 3" />
 <XAxis dataKey="name" />
 <YAxis />
 <Tooltip formatter={(value) => `$${value.toLocaleString()}`} />
 <Line type="monotone" dataKey="value" stroke="hsl(var(--chart-3))" strokeWidth={2} dot={{ fill:'hsl(var(--chart-3))' }} />
 </LineChart>
 </ResponsiveContainer>
 </CardContent>
 </Card>
 </div>
 </div>
 );
}
