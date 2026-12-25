package mv.obitech.crundi.ui.ds

import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsType

/** The type of a widget's native components (build spec 6, 4.5), on DsType, the same as the web's widget-native.css. */
object DsWidgetType {
    private val mono = DsType.Figures
    val Text = DsType.Control.copy(lineHeight = 19.5.sp)                    // 13 / 1.5 --t1
    val TextSm = Text.copy(fontSize = 12.sp, lineHeight = 18.sp)
    val TextLg = Text.copy(fontSize = 15.sp, lineHeight = 22.5.sp)
    val Meta = DsType.Meta                                                     // 12 --t3
    val HeadingLg = DsType.DialogTitle                                         // 15 / 500
    val HeadingMd = DsType.CardTitle                                           // 13 / 500
    val Label = DsType.Meta                                                    // 12 / 400 --t3
    val MetricLabel = DsType.Meta.copy(color = DsColors.T2)
    val MetricValue = TextStyle(fontFamily = DsType.Mono, fontSize = 22.sp, lineHeight = 28.sp, fontWeight = FontWeight.Medium, color = DsColors.T1).merge(mono)
    val MetricValueSm = MetricValue.copy(fontSize = 15.sp, lineHeight = 20.sp)
    val MetricValueLg = MetricValue.copy(fontSize = 32.sp, lineHeight = 38.sp)
    val Mono12 = DsType.Meta.merge(mono).copy(fontFamily = DsType.Mono)
    val Mono11 = Mono12.copy(fontSize = 11.sp, lineHeight = 14.sp)
    val Mono13 = Text.copy(fontFamily = DsType.Mono).merge(mono)
    val Key = DsType.Desc                                                      // 12.5 --t2
    val Value = Text
    val TableHead = DsType.Meta                                                // 12 / 400 --t3
    val TableCell = Text.copy(color = DsColors.T2)
    val Badge = DsType.Pill                                                    // 12 --t2
    val Step = DsType.Desc.copy(color = DsColors.T2)
    val Log = Mono12.copy(color = DsColors.T2, lineHeight = 18.sp)
    val Alert = DsType.Desc.copy(color = DsColors.T1)
    val FieldLabel = DsType.Meta.copy(color = DsColors.T2)
    val Error = DsType.Meta.copy(color = DsColors.Bad)
    val Chip = DsType.Meta.copy(fontSize = 11.5.sp, lineHeight = 16.sp)
    val NodeTitle = DsType.CardTitle
    val NodeSub = DsType.Meta.copy(color = DsColors.T2)
    val Total = MetricValueSm
}
