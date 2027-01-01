package com.nuvio.tv.ui.util

import java.util.Locale

private val vietnameseLabels = mapOf(
    "Unknown" to "Không rõ",
    "DV Only" to "Chỉ DV",
    "HDR Only" to "Chỉ HDR",
    "English" to "Tiếng Anh",
    "Hindi" to "Tiếng Hindi",
    "Italian" to "Tiếng Ý",
    "Spanish" to "Tiếng Tây Ban Nha",
    "French" to "Tiếng Pháp",
    "German" to "Tiếng Đức",
    "Portuguese" to "Tiếng Bồ Đào Nha",
    "Polish" to "Tiếng Ba Lan",
    "Czech" to "Tiếng Séc",
    "Latino" to "Tiếng Tây Ban Nha (Mỹ Latinh)",
    "Japanese" to "Tiếng Nhật",
    "Korean" to "Tiếng Hàn",
    "Chinese" to "Tiếng Trung",
    "Hebrew" to "Tiếng Do Thái",
    "Multi" to "Nhiều ngôn ngữ"
)

/** Stream filter options carry fixed English labels; technical names such as HDR10 stay as they are. */
fun localizedStreamOptionLabel(label: String): String =
    if (Locale.getDefault().language == "vi") vietnameseLabels[label] ?: label else label
