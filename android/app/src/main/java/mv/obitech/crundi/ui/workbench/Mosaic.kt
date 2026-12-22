package mv.obitech.crundi.ui.workbench

import org.json.JSONArray
import org.json.JSONObject

/**
 * The workbench layout: a tree of splits and leaves, the same shape and the
 * same operations as the web's mosaic (src/webapp-html.js, "Mosaic workbench
 * layout": mosLeaf, mosSplit, mosaicSync, mosaicAddKey, mosaicCollapseLeaf,
 * mosaicSplitLeaf, mosaicAssignToLeaf). A leaf holds one pane by its key, or
 * nothing (an empty slot that shows the launcher).
 *
 * On a phone, as on the mobile web, a top-level ROW split is the row of
 * full-width columns that snap when swiped; a COL split stacks panes in a
 * column with a draggable divider.
 *
 * Immutable: every operation returns a new tree. Pure Kotlin, unit-tested.
 */
sealed interface Mosaic {
    val id: String

    /** A slot. [pin]: pinned (Pin size and position), as the web's leaf.pin. */
    data class Leaf(override val id: String, val key: String?, val pin: Pin? = null) : Mosaic

    data class Split(override val id: String, val dir: Dir, val kids: List<Mosaic>, val sizes: List<Float>) : Mosaic

    /** ROW: side by side (on a phone, the swipe columns). COL: one above the other. */
    enum class Dir { Row, Col }

    companion object {
        private var seq = 0L
        fun newId(): String = "m" + System.nanoTime().toString(36) + (seq++).toString(36)
        fun leaf(key: String? = null) = Leaf(newId(), key)
        fun split(dir: Dir, kids: List<Mosaic>) = Split(newId(), dir, kids, even(kids.size))
        fun even(n: Int) = List(n) { 100f / n }

        /** The web's mosaicDefault: nothing, one pane, or a row of columns. */
        fun default(keys: List<String>): Mosaic = when (keys.size) {
            0 -> leaf(null)
            1 -> leaf(keys[0])
            else -> split(Dir.Row, keys.map { leaf(it) })
        }

        fun fromJson(s: String?): Mosaic? = runCatching { s?.let { read(JSONObject(it)) } }.getOrNull()

        // An empty pane's key is a JSON null, which optString reads as "null": it would be dropped as a pane that has gone.
        private fun read(o: JSONObject): Mosaic = if (o.optString("t") == "split") {
            val kids = o.getJSONArray("kids").let { a -> List(a.length()) { read(a.getJSONObject(it)) } }
            val sizes = o.optJSONArray("sizes")?.let { a -> List(a.length()) { a.getDouble(it).toFloat() } }?.takeIf { it.size == kids.size } ?: even(kids.size)
            Split(o.optString("_id").ifEmpty { newId() }, if (o.optString("dir") == "col") Dir.Col else Dir.Row, kids, sizes)
        } else Leaf(o.optString("_id").ifEmpty { newId() }, if (o.isNull("key")) null else o.optString("key").ifEmpty { null }, o.optJSONObject("pin")?.let { p -> Pin(p.dim("w"), p.dim("h")) })

        private fun JSONObject.dim(k: String): Float? = if (isNull(k)) null else optDouble(k).takeIf { !it.isNaN() }?.toFloat()
    }
}

/**
 * A pinned pane (the web's leaf.pin {w, h}): its size in dp on each axis it
 * holds, null where it flexes. Pinned on a tablet it keeps the size it had
 * when pinned, and the dividers beside it do not move it; pinned on the phone
 * (w and h null) it only keeps its place. Either way it is not moved or swapped.
 */
data class Pin(val w: Float? = null, val h: Float? = null)

/** The web's JSON shape, so a layout reads the same everywhere. */
fun Mosaic.toJson(): String = write(this).toString()

private fun write(m: Mosaic): JSONObject = when (m) {
    is Mosaic.Leaf -> JSONObject().put("t", "leaf").put("_id", m.id).put("key", m.key ?: JSONObject.NULL).also { o ->
        m.pin?.let { p -> o.put("pin", JSONObject().put("w", p.w?.toDouble() ?: JSONObject.NULL).put("h", p.h?.toDouble() ?: JSONObject.NULL)) }
    }
    is Mosaic.Split -> JSONObject().put("t", "split").put("_id", m.id).put("dir", if (m.dir == Mosaic.Dir.Col) "col" else "row")
        .put("sizes", JSONArray(m.sizes)).put("kids", JSONArray(m.kids.map { write(it) }))
}

fun Mosaic.leaves(): List<Mosaic.Leaf> = when (this) {
    is Mosaic.Leaf -> listOf(this)
    is Mosaic.Split -> kids.flatMap { it.leaves() }
}

fun Mosaic.keys(): List<String> = leaves().mapNotNull { it.key }
fun Mosaic.hasKey(key: String) = leaves().any { it.key == key }
fun Mosaic.leafOf(key: String) = leaves().firstOrNull { it.key == key }

/** Replace the node with this id by what [f] makes of it (null removes nothing: use collapse). */
private fun Mosaic.map(id: String, f: (Mosaic) -> Mosaic): Mosaic = when {
    this.id == id -> f(this)
    this is Mosaic.Split -> copy(kids = kids.map { it.map(id, f) })
    else -> this
}

private fun Mosaic.parentOf(id: String): Mosaic.Split? = when (this) {
    is Mosaic.Leaf -> null
    is Mosaic.Split -> if (kids.any { it.id == id }) this else kids.firstNotNullOfOrNull { it.parentOf(id) }
}

/** Put a pane in the first empty slot, else as a new column at the end (mosaicAddKey). */
fun Mosaic.addKey(key: String): Mosaic {
    val empty = leaves().firstOrNull { it.key == null }
    if (empty != null) return map(empty.id) { (it as Mosaic.Leaf).copy(key = key) }
    return when (this) {
        is Mosaic.Leaf -> Mosaic.split(Mosaic.Dir.Row, listOf(this, Mosaic.leaf(key)))
        is Mosaic.Split -> (kids + Mosaic.leaf(key)).let { copy(kids = it, sizes = Mosaic.even(it.size)) }
    }
}

/**
 * Put a new pane beside the pane [nextTo] (its leaf split to the right, the new pane in the new place), or, when
 * that pane is not in the layout, where [addKey] would.
 */
fun Mosaic.placeBeside(key: String, nextTo: String?): Mosaic {
    val leaf = nextTo?.let { leafOf(it) } ?: return addKey(key)
    val split = splitLeaf(leaf.id, Mosaic.Dir.Row)
    val all = split.leaves()
    val fresh = all.getOrNull(all.indexOfFirst { it.id == leaf.id } + 1) ?: return addKey(key)
    return split.assign(fresh.id, key)
}

/** Remove a leaf; a split left with one child is replaced by that child (mosaicCollapseLeaf). */
fun Mosaic.collapse(leafId: String): Mosaic {
    if (this.id == leafId) return Mosaic.leaf(null)
    val parent = parentOf(leafId) ?: return this
    val kids = parent.kids.filter { it.id != leafId }
    val replaced: Mosaic = if (kids.size == 1) kids[0] else parent.copy(kids = kids, sizes = Mosaic.even(kids.size))
    return map(parent.id) { replaced }
}

fun Mosaic.removeKey(key: String): Mosaic = leafOf(key)?.let { collapse(it.id) } ?: this

/** Keep the tree in step with the panes there are: drop gone ones, add new ones (mosaicSync). */
fun Mosaic?.sync(keys: List<String>): Mosaic {
    var t = this ?: return Mosaic.default(keys)
    for (k in t.keys()) if (k !in keys) t = t.removeKey(k)
    for (k in keys) if (!t.hasKey(k)) t = t.addKey(k)
    return t
}

/** Split a leaf: it keeps its pane, an empty slot goes beside it (mosaicSplitLeaf). */
fun Mosaic.splitLeaf(leafId: String, dir: Mosaic.Dir): Mosaic {
    val parent = parentOf(leafId)
    val fresh = Mosaic.leaf(null)
    if (parent != null && parent.dir == dir) {
        val i = parent.kids.indexOfFirst { it.id == leafId }
        val kids = parent.kids.toMutableList().apply { add(i + 1, fresh) }
        return map(parent.id) { parent.copy(kids = kids, sizes = Mosaic.even(kids.size)) }
    }
    return map(leafId) { Mosaic.split(dir, listOf(it, fresh)) }
}

/** The drop key of an empty slot (its leaf's id after it): a held pane can land there, as on the web's empty leaf. */
const val SLOT_DROP = "slot:"

/** Put a pane into a slot: swap if the slot is taken, else move it (mosaicAssignToLeaf). */
fun Mosaic.assign(leafId: String, key: String): Mosaic {
    val target = leaves().firstOrNull { it.id == leafId } ?: return this
    val source = leafOf(key)
    if (source?.id == target.id) return this
    if (source == null) return map(leafId) { (it as Mosaic.Leaf).copy(key = key) }
    if (target.key != null) {
        val tk = target.key
        return map(target.id) { (it as Mosaic.Leaf).copy(key = key) }.map(source.id) { (it as Mosaic.Leaf).copy(key = tk) }
    }
    return map(target.id) { (it as Mosaic.Leaf).copy(key = key) }.map(source.id) { (it as Mosaic.Leaf).copy(key = null) }.collapse(source.id)
}

/**
 * The phone strip's reorder (Issue 5d): the pane in leaf [fromLeafId] goes to leaf [toLeafId]'s place in layout
 * order and the panes between shift one place towards where it was, so the strip reads as dragged. The layout's
 * shape stays; only which pane sits in which leaf changes. Pinned leaves keep their panes and are stepped over;
 * moving a pinned pane, or onto a pinned leaf, changes nothing.
 */
fun Mosaic.moveInOrder(fromLeafId: String, toLeafId: String): Mosaic {
    val all = leaves()
    val from = all.firstOrNull { it.id == fromLeafId } ?: return this
    val to = all.firstOrNull { it.id == toLeafId } ?: return this
    if (from.id == to.id || from.pin != null || to.pin != null) return this
    val free = all.filter { it.pin == null }
    val keys = free.map { it.key }.toMutableList()
    val k = keys.removeAt(free.indexOf(from))
    keys.add(free.indexOf(to), k)
    var t = this
    free.forEachIndexed { i, l -> if (l.key != keys[i]) t = t.map(l.id) { (it as Mosaic.Leaf).copy(key = keys[i]) } }
    return t
}

/** Swap a pane with its neighbour in the top-level row (move a column left or right). */
fun Mosaic.moveColumn(key: String, by: Int): Mosaic {
    if (this !is Mosaic.Split || dir != Mosaic.Dir.Row) return this
    val i = kids.indexOfFirst { it.hasKey(key) }
    val j = i + by
    if (i < 0 || j !in kids.indices) return this
    val k = kids.toMutableList(); val tmp = k[i]; k[i] = k[j]; k[j] = tmp
    return copy(kids = k)
}

/** New sizes for a split (the divider was dragged). */
fun Mosaic.resize(splitId: String, sizes: List<Float>): Mosaic = map(splitId) { (it as? Mosaic.Split)?.copy(sizes = sizes) ?: it }

/** Which top-level column holds this key (for jumping to a pane), or -1. */
fun Mosaic.columnOf(key: String): Int = when {
    this is Mosaic.Split && dir == Mosaic.Dir.Row -> kids.indexOfFirst { it.hasKey(key) }
    hasKey(key) -> 0
    else -> -1
}

/** [columnOf] by a strip key: a pane's key, or an empty pane's (SLOT_DROP + its leaf id). */
fun Mosaic.stripColumn(k: String): Int =
    if (k.startsWith(SLOT_DROP)) columns().indexOfFirst { c -> c.leaves().any { it.key == null && SLOT_DROP + it.id == k } } else columnOf(k)

/** The top-level columns: a row split's children, or the whole tree as one. */
fun Mosaic.columns(): List<Mosaic> = if (this is Mosaic.Split && dir == Mosaic.Dir.Row) kids else listOf(this)

/** Pin a leaf ([pin] non-null) or unpin it (null). */
fun Mosaic.setPin(leafId: String, pin: Pin?): Mosaic = map(leafId) { (it as? Mosaic.Leaf)?.copy(pin = pin) ?: it }

/** Each pinned pane's pin, by its key. */
fun Mosaic.pins(): Map<String, Pin> = leaves().mapNotNull { l -> l.key?.let { k -> l.pin?.let { k to it } } }.toMap()

/** The same tree with each pane's pin given back to the leaf it now sits in. */
fun Mosaic.withPins(pins: Map<String, Pin>): Mosaic = when (this) {
    is Mosaic.Leaf -> key?.let { pins[it] }?.let { copy(pin = it) } ?: this
    is Mosaic.Split -> copy(kids = kids.map { it.withPins(pins) })
}

/**
 * Share the width out again (the web's mosaicFitToScreen): every split back
 * to even parts, all the way down. The layout keeps its shape, and a pinned
 * pane keeps its size, because a pin is a size of its own, not a share.
 */
fun Mosaic.evenOut(): Mosaic = when (this) {
    is Mosaic.Leaf -> this
    is Mosaic.Split -> copy(kids = kids.map { it.evenOut() }, sizes = Mosaic.even(kids.size))
}

/**
 * A layout preset (the web's mosaicApplyPreset): the panes [keys] in order
 * into the preset's slots (a slot left over is an empty one, to launch into),
 * then any beyond them as columns at the end. A pinned pane keeps its pin
 * wherever it lands ([pins], by key).
 */
fun presetTree(p: WbPreset, keys: List<String>, pins: Map<String, Pin> = emptyMap()): Mosaic {
    fun l(i: Int) = Mosaic.leaf(keys.getOrNull(i))
    val row = Mosaic.Dir.Row
    val col = Mosaic.Dir.Col
    var t: Mosaic = when (p) {
        WbPreset.TwoColumns -> Mosaic.split(row, listOf(l(0), l(1)))
        WbPreset.ThreeColumns -> Mosaic.split(row, listOf(l(0), l(1), l(2)))
        WbPreset.Cross -> Mosaic.split(row, listOf(Mosaic.split(col, listOf(l(0), l(2))), Mosaic.split(col, listOf(l(1), l(3)))))
        WbPreset.LeftRightSplit -> Mosaic.split(row, listOf(l(0), Mosaic.split(col, listOf(l(1), l(2)))))
        WbPreset.TopBottomSplit -> Mosaic.split(col, listOf(l(0), Mosaic.split(row, listOf(l(1), l(2)))))
    }
    for (k in keys) if (!t.hasKey(k)) t = t.addKey(k)
    return t.withPins(pins)
}

/**
 * The size a node keeps on each axis, in dp, or null where it flexes (the
 * web's mosaicFixed): a pinned leaf fixes both of its sizes; a split is
 * fixed along its own axis only when every part is (their sum and the
 * [gutter]s between), and across it by its largest fixed part.
 */
fun Mosaic.fixed(gutter: Float): Pin = when (this) {
    is Mosaic.Leaf -> pin ?: Pin()
    is Mosaic.Split -> {
        val fs = kids.map { it.fixed(gutter) }
        val along: (Pin) -> Float? = if (dir == Mosaic.Dir.Row) { f -> f.w } else { f -> f.h }
        val across: (Pin) -> Float? = if (dir == Mosaic.Dir.Row) { f -> f.h } else { f -> f.w }
        val a = if (fs.all { along(it) != null }) fs.sumOf { along(it)!!.toDouble() }.toFloat() + gutter * (kids.size - 1) else null
        val x = fs.mapNotNull(across).maxOrNull()
        if (dir == Mosaic.Dir.Row) Pin(a, x) else Pin(x, a)
    }
}

/** Does any pane in this node hold a pin? */
fun Mosaic.hasPin(): Boolean = leaves().any { it.pin != null }
