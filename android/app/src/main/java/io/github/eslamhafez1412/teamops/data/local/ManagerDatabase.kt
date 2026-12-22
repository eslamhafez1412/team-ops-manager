package io.github.eslamhafez1412.teamops.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

/** Phase 3.2: one database file for the offline copy and the pending queue. */
@Database(
    entities = [TaskEntity::class, AgentEntity::class, OfficeSnapshotEntity::class, PendingMutationEntity::class],
    version = 1,
    exportSchema = false
)
abstract class ManagerDatabase : RoomDatabase() {

    abstract fun dao(): ManagerDao

    companion object {
        @Volatile
        private var instance: ManagerDatabase? = null

        fun get(context: Context): ManagerDatabase =
            instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    ManagerDatabase::class.java,
                    "manager.db"
                ).fallbackToDestructiveMigration().build().also { instance = it }
            }
    }
}
