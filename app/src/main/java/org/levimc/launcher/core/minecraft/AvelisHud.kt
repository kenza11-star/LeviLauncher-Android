package org.levimc.launcher.core.minecraft

import android.app.AlertDialog
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject
import kotlin.math.min

/** Native lightweight overlay. All UI calls are on the activity main thread. */
internal class AvelisHud(
    private val context: Context,
    private val onConnect: () -> Unit,
    private val onStop: () -> Unit,
    private val onPanel: (Boolean) -> Unit
) {
    private val ink=0xFFF0F2F0.toInt()
    private val dim=0xFFB7C0BB.toInt()
    private val green=0xFF9CE0A5.toInt()
    private fun dp(v:Int)=(v*context.resources.displayMetrics.density+.5f).toInt()
    private fun bg(color:Int,stroke:Int=0):GradientDrawable=GradientDrawable().apply {
        setColor(color);cornerRadius=dp(6).toFloat()
        if(stroke!=0)setStroke(dp(1),stroke)
    }
    private fun text(value:String,size:Float,color:Int=ink,bold:Boolean=false)=TextView(context).apply{
        text=value;textSize=size;setTextColor(color);includeFontPadding=false
        if(bold)typeface=Typeface.DEFAULT_BOLD
    }
    private fun button(value:String,color:Int,click:()->Unit)=text(value,11f,color,true).apply{
        gravity=Gravity.CENTER;minHeight=dp(44);minWidth=dp(56)
        setPadding(dp(8),dp(5),dp(8),dp(5))
        isClickable=true;isFocusable=true;setOnClickListener{click()}
    }
    private val body=LinearLayout(context).apply{
        orientation=LinearLayout.VERTICAL;setPadding(dp(8),dp(5),dp(8),dp(7))
        background=bg(0xEA151B18.toInt(),0xFF45534A.toInt())
        elevation=dp(120).toFloat()
    }
    private val header=LinearLayout(context).apply{gravity=Gravity.CENTER_VERTICAL}
    private val status=text("OFFLINE",11f,dim,true)
    private val details=text("Tap AI to connect",10f,dim).apply{maxLines=2}
    private val metrics=text("",10f,dim).apply{visibility=View.GONE}
    private val map=LocalMap(context).apply{visibility=View.GONE}
    private val stop=button("STOP",0xFFFFB3AE.toInt()){onStop()}.apply{contentDescription="Emergency stop and disconnect AI";visibility=View.GONE}
    private val panelButton=button("AI",ink){openPanel()}.apply{contentDescription="AvelisMC control center"}
    private var panel:AlertDialog?=null
    private var panelText:TextView?=null
    private var mapEnabled=false
    private var connected=false
    private var state="OFFLINE"
    private var summary=""
    private var detailSummary=""
    private var metricsSummary=""
    private var lastFrame:JSONObject?=null
    private var dash:JSONObject?=null
    private var fps:Int?=null
    private var latency:Long?=null
    private var totalBytes=0L
    private var persistent=false
    private var ledgerError=false
    init{
        header.addView(panelButton)
        header.addView(status,LinearLayout.LayoutParams(0,-2,1f))
        header.addView(stop)
        body.addView(header)
        body.addView(details)
        body.addView(metrics,LinearLayout.LayoutParams(-1,-2).apply{topMargin=dp(4)})
        body.addView(map,LinearLayout.LayoutParams(dp(104),dp(104)).apply{topMargin=dp(6);gravity=Gravity.END})
    }
    fun attach(root:FrameLayout){
        val width=min(dp(230),(context.resources.displayMetrics.widthPixels*.44f).toInt()).coerceAtLeast(dp(154))
        root.addView(body,FrameLayout.LayoutParams(width,-2,Gravity.TOP or Gravity.END).apply{topMargin=dp(8);marginEnd=dp(8)})
    }
    fun state(value:String,online:Boolean,description:String=""){
        state=value;connected=online;summary=description
        status.text=value;status.setTextColor(if(value=="AI ACTIVE")green else dim)
        details.text=description.ifBlank{if(online)"Control paused" else "Tap AI to connect"}
        stop.visibility=if(online)View.VISIBLE else View.GONE
        if(value!="AI ACTIVE" && value!="OBSERVE"){lastFrame=null;map.setFrame(null);map.visibility=View.GONE}
        if(!online){dash=null;metricsSummary="";detailSummary="";metrics.visibility=View.GONE;totalBytes=0;fps=null;latency=null;persistent=false;ledgerError=false}
        renderPanel()
    }
    fun update(value:String,clients:List<String>,task:String,world:JSONObject?,rtt:Long,bytes:Long,fpsValue:Int?,dashboard:JSONObject?,stored:Boolean,storageError:Boolean){
        state=value;connected=true;status.text=value;status.setTextColor(if(value=="AI ACTIVE")green else dim)
        stop.visibility=View.VISIBLE
        summary=clients.joinToString(" · ").ifBlank{"No recent AI"}
        details.text=summary+"\n"+task.trim().take(60)
        lastFrame=world;fps=fpsValue;latency=rtt;totalBytes=bytes;dash=dashboard;persistent=stored;ledgerError=storageError
        val p=world?.optJSONArray("position")
        detailSummary=if(p!=null&&p.length()==3){
            val xyz=(0..2).joinToString(" "){kotlin.math.floor(p.optDouble(it)).toInt().toString()}
            "XYZ "+xyz+"  HP "+world.optDouble("health").toInt()
        }else "World data unavailable"
        metricsSummary=(fpsValue?.let{"${it} FPS"}?:"FPS —")+"  "+rtt+" ms  "+formatBytes(bytes)
        metrics.text=metricsSummary+"\n"+detailSummary;metrics.visibility=View.VISIBLE
        map.setFrame(world);map.visibility=if(mapEnabled&&map.hasGrid)View.VISIBLE else View.GONE
        renderPanel()
    }
    private fun formatBytes(n:Long)=if(n<1024) "$n B" else if(n<1048576) String.format(java.util.Locale.US,"%.1f KiB",n/1024.0) else String.format(java.util.Locale.US,"%.1f MiB",n/1048576.0)
    private fun renderPanel(){
        val view=panelText ?: return
        val d=dash;val c=d?.optJSONObject("counts");val tasks=d?.optJSONArray("tasks")
        val out=StringBuilder()
        out.append("Connection: ").append(state).append("\n").append(summary).append("\n\n")
        out.append("GAME TELEMETRY\n").append(detailSummary.ifBlank{"Unavailable"}).append("\n").append(metricsSummary.ifBlank{"No relay data"}).append("\n")
        out.append("Traffic counts JSON payload only; excludes TLS and headers.\n\n")
        out.append("TASK QUEUE\n")
        if(c==null)out.append("Unavailable\n") else{
            out.append("Queued ").append(c.optInt("queued")).append("  ·  Claimed ").append(c.optInt("claimed")).append("  ·  Interrupted ").append(c.optInt("interrupted")).append("\n")
            out.append("Done (reported) ").append(c.optInt("done")).append("  ·  Cancelled ").append(c.optInt("cancelled")).append("\n")
            if(tasks!=null)for(i in 0 until min(8,tasks.length())){val t=tasks.optJSONObject(i)?:continue;out.append("• ").append(t.optString("title").take(160)).append(" — ").append(t.optString("status")).append("\n")}
        }
        out.append("\nMEMORY & CHECKPOINTS\n")
        if(d==null)out.append("Unavailable") else out.append(d.optInt("notes")).append(" notes · ").append(d.optInt("checkpoints")).append(" checkpoints\n").append(if(persistent)"Persistent storage" else "Session RAM only").append(if(ledgerError)" · Storage error" else "")
        out.append("\n\nOpening this panel pauses control. Reconnect to grant control again.")
        val value=out.toString()
        if(view.text.toString()!=value)view.text=value
    }
    private fun openPanel(){
        if(panel?.isShowing==true)return
        if(!connected){onConnect();return}
        val container=LinearLayout(context).apply{orientation=LinearLayout.VERTICAL;setPadding(dp(18),dp(8),dp(18),dp(8))}
        panelText=text("",13f,Color.DKGRAY)
        container.addView(panelText)
        val toggle=android.widget.CheckBox(context).apply{text="Show observed minimap in HUD";isChecked=mapEnabled;setOnCheckedChangeListener{_,checked->mapEnabled=checked;map.visibility=if(checked&&map.hasGrid)View.VISIBLE else View.GONE}}
        container.addView(toggle)
        val scroll=ScrollView(context).apply{addView(container)}
        val dialog=AlertDialog.Builder(context).setTitle("AvelisMC · Control Center").setView(scroll)
            .setPositiveButton("Close",null).setNeutralButton("Reconnect"){_,_->onConnect()}
            .setNegativeButton("Disconnect"){_,_->onStop()}.create()
        panel=dialog;onPanel(true);renderPanel()
        dialog.setOnDismissListener{panel=null;panelText=null;onPanel(false)}
        dialog.show()
    }
    fun dispose(){panel?.dismiss();(body.parent as? ViewGroup)?.removeView(body)}
    private class LocalMap(context:Context):View(context){
        private val paint=Paint(Paint.ANTI_ALIAS_FLAG)
        private var rows=emptyList<String>()
        private var yaw:Float?=null
        val hasGrid get()=rows.isNotEmpty()
        fun setFrame(f:JSONObject?){
            val g=f?.optJSONArray("grid");val n=g?.length()?:0
            val next=if(n in 3..9&&n%2==1)(0 until n).map{g!!.optString(it)}.takeIf{it.all{r->r.length==n&&r.all{c->c=='0'||c=='1'||c=='?'}}}?:emptyList() else emptyList()
            val angle=f?.optJSONArray("rotation")?.optDouble(1)?.takeIf{it.isFinite()}?.toFloat()
            if(next==rows&&angle==yaw)return
            rows=next;yaw=angle;invalidate()
        }
        override fun onDraw(c:Canvas){
            super.onDraw(c);if(rows.isEmpty())return
            val n=rows.size;val pad=2f;val cell=(min(width,height)-pad*2)/n
            if(cell<=0)return
            for(z in 0 until n)for(x in 0 until n){
                paint.color=when(rows[z][x]){'1'->0xFF57785A.toInt();'0'->0xFF303A33.toInt();else->0xFF666B67.toInt()}
                c.drawRect(pad+x*cell,pad+z*cell,pad+(x+1)*cell-1,pad+(z+1)*cell-1,paint)
            }
            val cx=pad+cell*n/2;val cy=cx
            paint.color=Color.WHITE;c.drawCircle(cx,cy,cell*.24f,paint)
            yaw?.let{a->val radians=Math.toRadians(a.toDouble());paint.strokeWidth=2f;c.drawLine(cx,cy,cx-(kotlin.math.sin(radians)*cell*.52).toFloat(),cy+(kotlin.math.cos(radians)*cell*.52).toFloat(),paint)}
        }
    }
}
