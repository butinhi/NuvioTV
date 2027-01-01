package com.nuvio.tv.ui.util

import android.content.Context
import com.nuvio.tv.R

/** Add-ons ship English row names; translate the common ones and keep every other name as it is. */
fun localizedCatalogName(context: Context, name: String): String {
    val resource = when (name.trim().lowercase()) {
        "popular" -> R.string.catalog_name_popular
        "featured" -> R.string.catalog_name_featured
        "new" -> R.string.catalog_name_new
        "trending" -> R.string.catalog_name_trending
        "top rated" -> R.string.catalog_name_top_rated
        "latest" -> R.string.catalog_name_latest
        "recommended" -> R.string.catalog_name_recommended
        else -> return name
    }
    return context.getString(resource)
}
